// Edge Function: reschedule-booking (ARCHITECTURE.md §5).
// Two-party reschedule flow for a confirmed booking. One party proposes a new time;
// the counterparty accepts (applies it) or declines (clears the proposal).
// Deno runtime. No money moves here, but the new time still governs money later: the
// cancellation refund tier is computed from it, and the held PaymentIntent must be
// captured before its ~7-day authorization lapses. So the same window and clash rules as
// booking apply (APP_REVIEW_TICKETS.md T19).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireActiveUser } from '../_shared/auth.ts';
import {
  assertWithinAvailability,
  BOOKING_HORIZON_DAYS,
  BookingError,
  interviewClash,
} from '../_shared/booking.ts';
import { cancellationDeadlineFor, lockedRefundPercentOnAccept } from '../_shared/cancellation.ts';
import { serveWithErrorReporting } from '../_shared/observability.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Action = 'propose' | 'accept' | 'decline';

interface Body {
  bookingId?: string;
  action?: Action;
  newScheduledAt?: string;
  waiveLateFee?: boolean;
}

serveWithErrorReporting('reschedule-booking', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const {
      data: { user },
    } = await userClient.auth.getUser();
    if (!user) return Response.json({ error: 'Not authenticated' }, { status: 401, headers: cors });

    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!); // service role: bypasses RLS
    const inactiveResponse = await requireActiveUser(db, user.id, cors);
    if (inactiveResponse) return inactiveResponse;

    const body: Body = await req.json().catch(() => ({}));
    const { bookingId, action, newScheduledAt, waiveLateFee } = body;

    if (!bookingId) return Response.json({ error: 'Missing bookingId' }, { status: 400, headers: cors });
    if (action !== 'propose' && action !== 'accept' && action !== 'decline') {
      return Response.json({ error: 'Invalid action' }, { status: 400, headers: cors });
    }

    // Load the booking and verify the caller is a party to it.
    const { data: booking, error: loadErr } = await db
      .from('bookings')
      .select(
        'id, student_id, tutor_id, subject, status, dispute_status, scheduled_at, duration_minutes, reschedule_proposed_at, reschedule_proposed_by, reschedule_waive_late_fee, locked_refund_percent, stripe_payment_intent_id, hold_placed_at, created_at',
      )
      .eq('id', bookingId)
      .single();
    if (loadErr || !booking) {
      return Response.json({ error: 'Booking not found' }, { status: 404, headers: cors });
    }
    if (booking.student_id !== user.id && booking.tutor_id !== user.id) {
      return Response.json({ error: 'Not a party to this booking' }, { status: 403, headers: cors });
    }
    if (booking.dispute_status === 'flagged') {
      return Response.json({ error: 'This session is under review by the noot team.' }, { status: 409, headers: cors });
    }

    // Only confirmed bookings can be rescheduled.
    if (booking.status !== 'confirmed') {
      return Response.json(
        { error: `Cannot reschedule a booking with status '${booking.status}'` },
        { status: 409, headers: cors },
      );
    }

    const paymentCovers = (when: Date) => !booking.stripe_payment_intent_id ||
      when.getTime() + Number(booking.duration_minutes) * 60000 + 48 * 3600000 <=
        new Date(booking.hold_placed_at ?? booking.created_at).getTime() + 4 * 86400000;
    const paymentError = () => Response.json({
      error: 'The saved payment cannot cover that date. Cancel and book a new session.',
    }, { status: 409, headers: cors });

    const notifyOtherParty = async (title: string, body: (name: string) => string) => {
      const recipient = booking.student_id === user.id ? booking.tutor_id : booking.student_id;
      const fallbackName = booking.tutor_id === user.id ? 'Your tutor' : 'Your student';
      let name = fallbackName;
      try {
        const { data: caller, error: callerErr } = await db
          .from('users')
          .select('first_name')
          .eq('id', user.id)
          .maybeSingle();
        if (callerErr) throw callerErr;
        name = caller?.first_name?.trim() || fallbackName;
      } catch (e) {
        console.error('reschedule-booking notification name lookup failed', e);
      }

      try {
        const { error: notificationErr } = await db.rpc('create_notification', {
          p_user: recipient,
          p_type: 'booking',
          p_title: title,
          p_body: body(name),
          p_data: { bookingId: booking.id },
        });
        if (notificationErr) throw notificationErr;
      } catch (e) {
        console.error('reschedule-booking notification failed', e);
      }
    };

    if (action === 'propose') {
      const { data: extension, error: extensionError } = await db.from('session_extensions').select('id')
        .eq('booking_id', booking.id).eq('status', 'approved').limit(1).maybeSingle();
      if (extensionError) throw extensionError;
      if (extension) return Response.json({ error: 'A session with approved extra time cannot be moved.' }, { status: 409, headers: cors });

      if (!newScheduledAt) {
        return Response.json({ error: 'Missing newScheduledAt' }, { status: 400, headers: cors });
      }
      const when = new Date(newScheduledAt);
      if (isNaN(when.getTime())) {
        return Response.json({ error: 'Invalid newScheduledAt' }, { status: 400, headers: cors });
      }

      // The proposed time is subject to the same rules as an original booking. Without
      // these a party could move a session into the past and then "late cancel" it for a
      // 0% refund, or push it months out so the hold lapsed and the tutor went unpaid.
      const now = Date.now();
      if (when.getTime() <= now) {
        return Response.json({ error: 'Pick a time in the future.' }, { status: 400, headers: cors });
      }
      if (when.getTime() > now + BOOKING_HORIZON_DAYS * 24 * 60 * 60 * 1000) {
        return Response.json(
          { error: `Sessions can only be moved up to ${BOOKING_HORIZON_DAYS} days ahead.` },
          { status: 400, headers: cors },
        );
      }
      if (!paymentCovers(when)) return paymentError();
      if (booking.student_id === user.id) {
        try {
          await assertWithinAvailability(
            db,
            booking.tutor_id as string,
            when.getTime(),
            Number(booking.duration_minutes),
          );
        } catch (e) {
          if (e instanceof BookingError && e.reason === 'outside_availability') {
            return Response.json({ error: e.message }, { status: 409, headers: cors });
          }
          throw e;
        }
      }

      // Don't propose a slot the tutor already has taken.
      const durationMinutes = Number(booking.duration_minutes ?? 0);
      const startMs = when.getTime();
      const endMs = startMs + durationMinutes * 60 * 1000;
      const { data: clashes, error: clashErr } = await db
        .from('bookings')
        .select('id, scheduled_at, duration_minutes')
        .eq('tutor_id', booking.tutor_id)
        .neq('id', bookingId)
        .in('status', ['pending', 'confirmed'])
        .gte('scheduled_at', new Date(startMs - 8 * 60 * 60 * 1000).toISOString())
        .lte('scheduled_at', new Date(endMs).toISOString());
      if (clashErr) throw clashErr;
      for (const b of clashes ?? []) {
        const bStart = new Date(b.scheduled_at as string).getTime();
        const bEnd = bStart + Number(b.duration_minutes ?? 0) * 60 * 1000;
        if (bStart < endMs && startMs < bEnd) {
          return Response.json(
            { error: 'That time is already booked. Please pick another.' },
            { status: 409, headers: cors },
          );
        }
      }

      // Nor one the noot team has taken for this tutor's interview (ERR-032) — in the same
      // words, so the two can't be told apart.
      if (await interviewClash(db, booking.tutor_id as string, startMs, endMs)) {
        return Response.json(
          { error: 'That time is already booked. Please pick another.' },
          { status: 409, headers: cors },
        );
      }

      // TODO: enforce the 3-reschedule auto-refund rule.
      const { data: proposed, error } = await db
        .from('bookings')
        .update({
          reschedule_proposed_at: when.toISOString(),
          reschedule_proposed_by: user.id,
          reschedule_waive_late_fee: user.id === booking.tutor_id && waiveLateFee === true,
          // status stays 'confirmed' while a proposal is pending.
        })
        .eq('id', bookingId).eq('status', 'confirmed')
        .eq('duration_minutes', booking.duration_minutes).select('id').maybeSingle();
      if (error) throw error;
      if (!proposed) return Response.json({ error: 'This session changed. Refresh and try again.' }, { status: 409, headers: cors });
      await notifyOtherParty(
        'New time proposed',
        (name) => `${name} asked to move your ${booking.subject} session. Tap to accept or decline.`,
      );
      return Response.json({ ok: true }, { headers: cors });
    }

    // accept / decline both require a pending proposal.
    if (!booking.reschedule_proposed_at || !booking.reschedule_proposed_by) {
      return Response.json({ error: 'No pending reschedule proposal' }, { status: 409, headers: cors });
    }

    // ...and must come from the OTHER party. This is a two-party flow; accepting your own
    // proposal made it a one-sided rewrite of the session time, which is how the past-date
    // and far-future attacks above were reachable at all.
    if (booking.reschedule_proposed_by === user.id) {
      return Response.json(
        { error: 'Only the other person can respond to your proposal.' },
        { status: 403, headers: cors },
      );
    }

    if (action === 'accept') {
      const newTime = new Date(booking.reschedule_proposed_at);
      if (!paymentCovers(newTime)) return paymentError();
      if (newTime.getTime() > Date.now() + BOOKING_HORIZON_DAYS * 86400000) {
        return Response.json({ error: 'That time is outside the booking window.' }, { status: 409, headers: cors });
      }
      // A proposal can sit unanswered until its time has passed — re-check on the way in.
      if (newTime.getTime() <= Date.now()) {
        return Response.json(
          { error: 'That proposed time has already passed. Ask for a new time.' },
          { status: 409, headers: cors },
        );
      }
      // New cancellation deadline is 12h before the new session time.
      const deadline = cancellationDeadlineFor(newTime);
      const waived = (booking.reschedule_proposed_by === booking.tutor_id && booking.reschedule_waive_late_fee) ||
        (user.id === booking.tutor_id && waiveLateFee === true);
      const lockedRefundPercent = lockedRefundPercentOnAccept(
        booking.scheduled_at, Date.now(), booking.locked_refund_percent, waived,
      );
      const applyProposal = () =>
        db
          .from('bookings')
          .update({
            scheduled_at: newTime.toISOString(),
            cancellation_deadline: deadline.toISOString(),
            reschedule_proposed_at: null,
            reschedule_proposed_by: null,
            reschedule_waive_late_fee: false,
            locked_refund_percent: lockedRefundPercent,
          })
          .eq('id', bookingId).eq('status', 'confirmed')
          .eq('reschedule_proposed_at', booking.reschedule_proposed_at)
          .eq('reschedule_proposed_by', booking.reschedule_proposed_by)
          .eq('reschedule_waive_late_fee', booking.reschedule_waive_late_fee)
          .eq('scheduled_at', booking.scheduled_at).select('id').maybeSingle();
      // A concurrent write for this tutor can deadlock against the exclusion constraint
      // (40P01); the abort is transient, so retry the identical update once.
      let { data: moved, error } = await applyProposal();
      if (error?.code === '40P01') {
        ({ data: moved, error } = await applyProposal());
      }
      // The slot was free at propose time but taken since (bookings_tutor_no_overlap, 0063).
      if (error?.code === '23P01' || error?.code === '40P01') {
        return Response.json(
          { error: 'That time was booked after it was suggested. Decline it and suggest another time.' },
          { status: 409, headers: cors },
        );
      }
      if (error) throw error;
      if (!moved) return Response.json({ error: 'This session changed. Refresh and try again.' }, { status: 409, headers: cors });
      // TODO(stripe): no money movement — schedule change only.
      await notifyOtherParty(
        'Session moved',
        (name) => `${name} accepted the new time for ${booking.subject}.`,
      );
      return Response.json({ ok: true, lockedRefundPercent }, { headers: cors });
    }

    // action === 'decline'
    const { error } = await db
      .from('bookings')
      .update({
        reschedule_proposed_at: null,
        reschedule_proposed_by: null,
        reschedule_waive_late_fee: false,
      })
      .eq('id', bookingId);
    if (error) throw error;
    await notifyOtherParty(
      'New time declined',
      (name) => `${name} declined the new time for ${booking.subject}. Your session stays at its original time.`,
    );
    return Response.json({ ok: true }, { headers: cors });
  } catch (e) {
    if (e instanceof BookingError) {
      return Response.json({ error: e.message }, { status: e.status, headers: cors });
    }
    console.error('reschedule-booking failed', JSON.stringify(e), e);
    return Response.json(
      { error: 'Something went wrong rescheduling that session. Please try again.' },
      { status: 400, headers: cors },
    );
  }
});
