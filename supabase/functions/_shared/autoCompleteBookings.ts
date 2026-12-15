import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { completeBooking, type CompleteResult } from './completeBooking.ts';
import { fetchAttendance, classifyAttendance } from './daily.ts';
import { settleNoShow } from './settleNoShow.ts';
import { BookingError } from './booking.ts';
import { retryLateCancelPayout } from './lateCancelPayout.ts';
import {
  releaseSettlementLock,
  settlementExistingIntentFilter,
  settlementUnlockedFilter,
} from './settlementLock.ts';

type BookingRow = {
  id: string;
  student_id: string;
  tutor_id: string;
  status: string;
  scheduled_at: string;
  scheduled_end: string;
  duration_minutes: number;
  session_type: string;
  daily_room_name: string | null;
  stripe_payment_intent_id: string | null;
  stripe_transfer_id?: string | null;
  payout_failed_at?: string | null;
  tutor_payout_amount: number;
  price: number;
  created_at: string;
  hold_placed_at: string | null;
  no_show_claim_party?: 'student' | 'tutor' | null;
  no_show_claimed_at?: string | null;
  no_show_contested_at?: string | null;
  completion_claimed_at?: string | null;
  completion_objected_at?: string | null;
};

const bookingFields = 'id, student_id, tutor_id, status, scheduled_at, scheduled_end, duration_minutes, session_type, daily_room_name, stripe_payment_intent_id, stripe_transfer_id, payout_failed_at, tutor_payout_amount, price, created_at, hold_placed_at, no_show_claim_party, no_show_claimed_at, no_show_contested_at, completion_claimed_at, completion_objected_at';

async function attendance(booking: BookingRow) {
  if (booking.session_type !== 'video' || !booking.daily_room_name) {
    return { map: null, snapshot: { checked_at: new Date().toISOString(), unavailable: true } as Record<string, unknown> };
  }
  const map = await fetchAttendance(
    booking.daily_room_name, booking.scheduled_at, Number(booking.duration_minutes), booking.student_id, booking.tutor_id,
  );
  const snapshot = map
    ? {
      checked_at: new Date().toISOString(),
      student_seconds: Math.round(map.get(booking.student_id) ?? 0),
      tutor_seconds: Math.round(map.get(booking.tutor_id) ?? 0),
    }
    : { checked_at: new Date().toISOString(), unavailable: true };
  return { map, snapshot };
}

function holdExpired(booking: BookingRow, sixDaysAgo: Date): boolean {
  if (!booking.stripe_payment_intent_id) return false;
  const basis = booking.hold_placed_at ?? booking.created_at;
  return Date.parse(basis) <= sixDaysAgo.getTime();
}

async function markUnderReview(
  db: SupabaseClient,
  booking: BookingRow,
  reason: string,
  snapshot: Record<string, unknown>,
  claimKind: 'no_show' | 'completion' | 'fallback',
) {
  let query = db.from('bookings').update({
    dispute_status: 'flagged',
    dispute_reason: reason,
    attendance: snapshot,
  }).eq('id', booking.id).eq('status', 'confirmed').eq('dispute_status', 'none')
    .eq('scheduled_end', booking.scheduled_end)
    .or(settlementUnlockedFilter());
  if (claimKind === 'no_show') {
    query = query.eq('no_show_claimed_at', booking.no_show_claimed_at).is('no_show_contested_at', null);
  } else {
    query = query.is('no_show_claimed_at', null);
    query = booking.completion_claimed_at
      ? query.eq('completion_claimed_at', booking.completion_claimed_at)
      : query.is('completion_claimed_at', null);
  }
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function autoCompleteBookings(
  db: SupabaseClient,
  url: string,
  complete: typeof completeBooking = completeBooking,
  clock = new Date(),
  retryCancellation: typeof retryLateCancelPayout = retryLateCancelPayout,
): Promise<CompleteResult> {
  const now = clock.toISOString();
  const ended48HoursAgo = new Date(clock.getTime() - 48 * 60 * 60 * 1000).toISOString();
  const created6DaysAgo = new Date(clock.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString();
  const held4DaysAgo = new Date(clock.getTime() - 4 * 24 * 60 * 60 * 1000).toISOString();
  const held6DaysAgo = new Date(clock.getTime() - 6 * 24 * 60 * 60 * 1000);
  const retryBefore = new Date(clock.getTime() - 60 * 60 * 1000).toISOString();
  const retryDue = `payout_failed_at.lt.${retryBefore},and(payout_failed_at.is.null,stripe_transfer_id.is.null,updated_at.lt.${retryBefore})`;

  const { data: fallback, error: fallbackError } = await db.from('bookings').select(bookingFields)
    .eq('status', 'confirmed').eq('dispute_status', 'none').is('no_show_party', null)
    .is('no_show_claimed_at', null).is('completion_claimed_at', null)
    .lte('scheduled_end', now)
    .or(`scheduled_end.lte.${ended48HoursAgo},and(stripe_payment_intent_id.not.is.null,hold_placed_at.lte.${held4DaysAgo}),and(hold_placed_at.is.null,stripe_payment_intent_id.not.is.null,created_at.lte.${created6DaysAgo})`)
    .order('scheduled_end', { ascending: true }).limit(25);
  if (fallbackError) {
    console.error('auto-complete-sessions: booking lookup failed');
    return { status: 500, body: { error: 'Could not load sessions' } };
  }

  const { data: noShowClaims, error: noShowError } = await db.from('bookings').select(bookingFields)
    .eq('status', 'confirmed').eq('dispute_status', 'none').is('no_show_party', null)
    .not('no_show_claimed_at', 'is', null).is('no_show_contested_at', null)
    .lte('scheduled_end', now).order('no_show_claimed_at', { ascending: true }).limit(25);
  if (noShowError) return { status: 500, body: { error: 'Could not load no-show claims' } };

  const { data: completionClaims, error: completionError } = await db.from('bookings').select(bookingFields)
    .eq('status', 'confirmed').eq('dispute_status', 'none').is('no_show_party', null)
    .is('no_show_claimed_at', null).not('completion_claimed_at', 'is', null).is('completion_objected_at', null)
    .lte('scheduled_end', now).order('completion_claimed_at', { ascending: true }).limit(25);
  if (completionError) return { status: 500, body: { error: 'Could not load completion claims' } };

  const { data: retries, error: retryError } = await db.from('bookings')
    .select('id, tutor_id, status, scheduled_at, duration_minutes, stripe_payment_intent_id, stripe_transfer_id, payout_failed_at, tutor_payout_amount, price')
    .eq('status', 'completed').eq('dispute_status', 'none').is('no_show_party', null)
    .gt('price', 0).gt('tutor_payout_amount', 0).like('stripe_payment_intent_id', 'pi_%')
    .or(retryDue).order('payout_failed_at', { ascending: true, nullsFirst: true })
    .order('updated_at', { ascending: true }).limit(25);
  if (retryError) return { status: 500, body: { error: 'Could not load payout retries' } };

  const { data: cancellationRetries, error: cancellationRetryError } = await db.from('bookings')
    .select('id, tutor_id, tutor:users!bookings_tutor_id_fkey!inner(id)')
    .eq('status', 'cancelled').eq('dispute_status', 'none')
    .eq('tutor.status', 'active').is('tutor.deleted_at', null)
    .eq('cancelled_from_status', 'confirmed').eq('cancelled_by_role', 'student')
    .lt('payout_failed_at', retryBefore).gt('tutor_payout_amount', 0)
    .like('stripe_payment_intent_id', 'pi_%')
    .order('payout_failed_at', { ascending: true }).limit(25);
  if (cancellationRetryError) return { status: 500, body: { error: 'Could not load cancellation payout retries' } };

  const candidates = [
    ...(fallback ?? []),
    ...(noShowClaims ?? []),
    ...(completionClaims ?? []),
    ...(retries ?? []),
    ...(cancellationRetries ?? []),
  ];
  const tutorIds: string[] = [...new Set(
    candidates.map((booking) => booking.tutor_id).filter((id): id is string => typeof id === 'string' && id.length > 0),
  )];
  const tutorById = new Map<string, { status: string; deleted_at: string | null }>();
  if (tutorIds.length) {
    const { data: tutors, error: tutorError } = await db
      .from('users')
      .select('id, status, deleted_at')
      .in('id', tutorIds);
    if (tutorError) {
      console.error('auto-complete-sessions: tutor lookup failed');
      return { status: 500, body: { error: 'Could not check tutor availability' } };
    }
    for (const tutor of tutors ?? []) tutorById.set(tutor.id, tutor);
  }

  let completed = 0;
  let noShowsSettled = 0;
  let holdExpiredCount = 0;
  let failed = 0;
  const isTutorEligible = (booking: Pick<BookingRow, 'id' | 'tutor_id'>): boolean => {
    const tutor = tutorById.get(booking.tutor_id);
    if (!tutor || tutor.status !== 'active' || tutor.deleted_at !== null) {
      console.error('auto-complete-sessions: skipped booking for inactive or deleted tutor', booking.id);
      return false;
    }
    return true;
  };

  const processCompletion = async (booking: BookingRow) => {
    const claimKind = booking.completion_claimed_at ? 'completion' : 'fallback';
    const { map, snapshot } = await attendance(booking);
    if (booking.session_type === 'video' && map && !classifyAttendance({
      studentSeconds: Math.round(map.get(booking.student_id) ?? 0),
      tutorSeconds: Math.round(map.get(booking.tutor_id) ?? 0),
    }).tutorAttended) {
      await markUnderReview(db, booking, 'Completed with no tutor video attendance', snapshot, claimKind);
      return;
    }
    const lockId = crypto.randomUUID();
    const lockNow = new Date();
    const applyClaimGuards = <T extends { eq: (c: string, v: unknown) => T; is: (c: string, v: unknown) => T }>(q: T) => {
      let query = q.eq('id', booking.id).eq('status', 'confirmed').eq('dispute_status', 'none')
        .eq('scheduled_end', booking.scheduled_end)
        .is('no_show_claimed_at', null);
      return booking.completion_claimed_at
        ? query.eq('completion_claimed_at', booking.completion_claimed_at)
        : query.is('completion_claimed_at', null);
    };
    let createdIntent = false;
    const { data: freshReady, error: freshErr } = await applyClaimGuards(
      db.from('bookings').update({
        attendance: snapshot,
        settlement_locked_at: lockNow.toISOString(),
        settlement_lock_id: lockId,
        settlement_intent: 'completed',
      }),
    ).or(settlementUnlockedFilter(lockNow)).select('id').maybeSingle();
    if (freshErr) throw freshErr;
    let ready = freshReady;
    if (ready) {
      createdIntent = true;
    } else {
      const { data: inheritedReady, error: inheritedErr } = await applyClaimGuards(
        db.from('bookings').update({
          attendance: snapshot,
          settlement_locked_at: lockNow.toISOString(),
          settlement_lock_id: lockId,
        }),
      ).or(settlementExistingIntentFilter('completed', lockNow)).select('id').maybeSingle();
      if (inheritedErr) throw inheritedErr;
      ready = inheritedReady;
    }
    if (!ready) return;
    let finalized = false;
    let stripeMutated = false;
    let preStripeFailure = false;
    try {
      const result = await complete(db, url, booking, undefined, {
        expectedDisputeStatus: 'none',
        heldLockId: lockId,
        clearLockOnTerminal: true,
        onStripeMutated: () => { stripeMutated = true; },
      });
      if (result.preStripeFailure) preStripeFailure = true;
      if (result.status === 200 && result.body.status === 'completed') {
        finalized = true;
        completed += 1;
      } else if (result.body.holdExpired === true) {
        finalized = true;
        holdExpiredCount += 1;
      } else {
        if (result.terminalCommitted) finalized = true;
        failed += 1;
        console.error('auto-complete-sessions: booking was not completed', booking.id);
      }
    } catch (err) {
      if (err instanceof BookingError && !stripeMutated) preStripeFailure = true;
      throw err;
    } finally {
      if (!finalized) {
        await releaseSettlementLock(db, booking.id, lockId, {
          clearIntent: createdIntent && !stripeMutated && preStripeFailure,
        });
      }
    }
  };

  for (const booking of (noShowClaims ?? []) as BookingRow[]) {
    const claimAt = Date.parse(booking.no_show_claimed_at ?? '');
    const dueByWindow = Number.isFinite(claimAt) && claimAt <= clock.getTime() - 24 * 60 * 60 * 1000;
    if (!dueByWindow && !holdExpired(booking, held6DaysAgo)) continue;
    if (!isTutorEligible(booking)) continue;
    try {
      const { map, snapshot } = await attendance(booking);
      const accusedId = booking.no_show_claim_party === 'tutor' ? booking.tutor_id : booking.student_id;
      if (booking.session_type === 'video' && map && classifyAttendance({
        studentSeconds: Math.round(map.get(booking.student_id) ?? 0),
        tutorSeconds: Math.round(map.get(booking.tutor_id) ?? 0),
      })[booking.no_show_claim_party === 'tutor' ? 'tutorAttended' : 'studentAttended']) {
        await markUnderReview(db, booking, 'No-show report contradicted by video attendance', snapshot, 'no_show');
        continue;
      }
      const party = booking.no_show_claim_party ?? 'student';
      const intent = party === 'tutor' ? 'tutor_no_show' : 'student_no_show';
      const lockId = crypto.randomUUID();
      const lockNow = new Date();
      let createdIntent = false;
      const { data: freshOpen, error: freshErr } = await db.from('bookings').update({
        attendance: snapshot,
        settlement_locked_at: lockNow.toISOString(),
        settlement_lock_id: lockId,
        settlement_intent: intent,
      })
        .eq('id', booking.id).eq('status', 'confirmed').eq('dispute_status', 'none')
        .eq('no_show_claimed_at', booking.no_show_claimed_at).is('no_show_contested_at', null)
        .or(settlementUnlockedFilter(lockNow))
        .select('id').maybeSingle();
      if (freshErr) throw freshErr;
      let stillOpen = freshOpen;
      if (stillOpen) {
        createdIntent = true;
      } else {
        const { data: inheritedOpen, error: inheritedErr } = await db.from('bookings').update({
          attendance: snapshot,
          settlement_locked_at: lockNow.toISOString(),
          settlement_lock_id: lockId,
        })
          .eq('id', booking.id).eq('status', 'confirmed').eq('dispute_status', 'none')
          .eq('no_show_claimed_at', booking.no_show_claimed_at).is('no_show_contested_at', null)
          .or(settlementExistingIntentFilter(intent, lockNow))
          .select('id').maybeSingle();
        if (inheritedErr) throw inheritedErr;
        stillOpen = inheritedOpen;
      }
      if (!stillOpen) continue;
      let finalized = false;
      let stripeMutated = false;
      let preStripeFailure = false;
      try {
        const result = await settleNoShow(db, booking.id, party, undefined, {
          expectedDisputeStatus: 'none',
          heldLockId: lockId,
          clearLockOnTerminal: true,
          onStripeMutated: () => { stripeMutated = true; },
        });
        if (result.preStripeFailure) preStripeFailure = true;
        if (result.status === 200) {
          finalized = true;
          noShowsSettled += 1;
        } else {
          if (result.terminalCommitted) finalized = true;
          failed += 1;
          console.error('auto-complete-sessions: no-show claim settlement failed', booking.id);
        }
      } catch (err) {
        if (err instanceof BookingError && !stripeMutated) preStripeFailure = true;
        throw err;
      } finally {
        if (!finalized) {
          await releaseSettlementLock(db, booking.id, lockId, {
            clearIntent: createdIntent && !stripeMutated && preStripeFailure,
          });
        }
      }
    } catch {
      failed += 1;
      console.error('auto-complete-sessions: no-show claim failed', booking.id);
    }
  }

  for (const booking of (completionClaims ?? []) as BookingRow[]) {
    const claimAt = Date.parse(booking.completion_claimed_at ?? '');
    if (!(Number.isFinite(claimAt) && claimAt <= clock.getTime() - 24 * 60 * 60 * 1000)
        && !holdExpired(booking, held6DaysAgo)) continue;
    if (!isTutorEligible(booking)) continue;
    try { await processCompletion(booking); }
    catch {
      failed += 1;
      console.error('auto-complete-sessions: completion claim failed', booking.id);
    }
  }
  for (const booking of (fallback ?? []) as BookingRow[]) {
    if (!isTutorEligible(booking)) continue;
    try { await processCompletion(booking); }
    catch {
      failed += 1;
      console.error('auto-complete-sessions: booking failed', booking.id);
    }
  }

  for (const booking of retries ?? []) {
    if (!isTutorEligible(booking)) continue;
    try {
      const { data: claimed, error } = await db.from('bookings').update({ payout_failed_at: now })
        .eq('id', booking.id).eq('status', 'completed').or(retryDue).select('id');
      if (error) throw error;
      if (!claimed?.length) continue;
      const result = await complete(db, url, booking);
      if (result.status === 200 && result.body.status === 'completed') completed += 1;
      else {
        failed += 1;
        console.error('auto-complete-sessions: payout retry failed', booking.id);
      }
    } catch {
      failed += 1;
      console.error('auto-complete-sessions: payout retry failed', booking.id);
    }
  }

  let cancellationPayoutsRetried = 0;
  for (const booking of cancellationRetries ?? []) {
    if (!isTutorEligible(booking)) continue;
    try {
      const result = await retryCancellation(db, booking.id, retryBefore, now);
      if (result === 'paid') cancellationPayoutsRetried += 1;
      if (result !== 'failed') continue;
    } catch {
      // Leave the failure marker so a later run can reconcile the transfer.
    }
    failed += 1;
    console.error('auto-complete-sessions: cancellation payout retry failed', booking.id);
  }

  return { status: 200, body: { completed, noShowsSettled, holdExpired: holdExpiredCount, failed, cancellationPayoutsRetried } };
}
