// Edge Function: confirm-booking.
// The caller (user.id) is the STUDENT. Creates a pending booking request with an
// optional request note; the conversation is created only when the tutor accepts.
//
// Body: { tutorId, courseCode, scheduledAt, durationMinutes, sessionType, location,
//         meetingLink, message, paymentIntentId }. The price is NOT accepted from the
// client — resolveBooking() re-derives it from tutor_courses.hourly_rate and the held
// PaymentIntent is retrieved and checked against it (T5). Before that check existed, an
// inflated `price` against a small hold became a real transfer in complete-session.
//
// An admin student (public.is_admin() on the caller's JWT) books for free: the row is
// priced $0 with no PaymentIntent, no credit and no payout, and every later step
// (accept, chat, cancel, complete, no-show) already treats a null PaymentIntent as
// "nothing to move". Nobody else can reach that path — the price always comes from
// resolveBooking and a non-admin without a real `pi_` hold is refused below.
//
// Self-contained: SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
// are auto-injected by the runtime.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { isAdmin, requireActiveUser } from '../_shared/auth.ts';
import { BookingAgeError, requireBookingAge } from '../_shared/age.ts';
import { acceptDeadline } from '../_shared/acceptance.ts';
import { BookingError, freeBookingFor, IMMEDIATE_HOLD_DAYS, resolveBooking, SLOT_TAKEN_NOT_CHARGED, type ResolvedBooking } from '../_shared/booking.ts';
import { cancellationDeadlineFor } from '../_shared/cancellation.ts';
import { creditToApply, parseCreditCents } from '../_shared/credits.ts';
import { serveWithErrorReporting } from '../_shared/observability.ts';
import { ownedCustomerId } from '../_shared/stripeCustomer.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

serveWithErrorReporting('confirm-booking', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return Response.json({ error: 'Not authenticated' }, { status: 401, headers: cors });

    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!); // service role: bypasses RLS
    const inactiveResponse = await requireActiveUser(db, user.id, cors);
    if (inactiveResponse) return inactiveResponse;

    const body = await req.json().catch(() => ({}));
    const repeatWeeks = body?.repeatWeeks;
    if (repeatWeeks !== undefined && (!Number.isInteger(repeatWeeks) || repeatWeeks < 2 || repeatWeeks > 12)) {
      return Response.json({ error: 'repeatWeeks must be an integer from 2 to 12.' }, { status: 400, headers: cors });
    }

    const {
      courseCode,
      sessionType,
      location,
      paymentIntentId,
      setupIntentId,
    } = body as {
      courseCode?: string;
      sessionType?: string;
      location?: string;
      meetingLink?: string;
      paymentIntentId?: string;
      setupIntentId?: string;
    };
    const message = body?.message;
    if (message !== undefined && typeof message !== 'string') {
      return Response.json({ error: 'Your note must be text.' }, { status: 400, headers: cors });
    }
    const requestNote = typeof message === 'string' ? message.trim() || null : null;
    if (requestNote && Array.from(requestNote).length > 1000) {
      return Response.json(
        { error: 'Your note must be 1,000 characters or fewer.' },
        { status: 400, headers: cors },
      );
    }

    if (sessionType !== 'in_person' && sessionType !== 'video') {
      return Response.json(
        { error: "sessionType must be 'in_person' or 'video'." },
        { status: 400, headers: cors },
      );
    }

    // The caller is the student and must be a party to the booking they create.
    const studentId = user.id;

    await requireBookingAge(db, studentId, body?.tutorId);

    // Single source of truth for price, fee, payout and tutor eligibility. This also
    // rejects blocked pairs, which the service-role inserts below would otherwise bypass.
    let resolved: ResolvedBooking;
    try {
      resolved = await resolveBooking(db, {
        studentId,
        tutorId: body?.tutorId,
        courseCode,
        durationMinutes: body?.durationMinutes,
        scheduledAt: body?.scheduledAt,
      });
    } catch (e) {
      // An early validation failure can leave an authorized hold unused. Release it
      // only when it belongs to this student and tutor and no booking uses it.
      if (e instanceof BookingError && (e.reason === 'slot_taken' || e.reason === 'too_soon')) {
        try {
          const earlyStripeKey = Deno.env.get('STRIPE_SECRET_KEY');
          if (earlyStripeKey && typeof paymentIntentId === 'string' && paymentIntentId.startsWith('pi_')) {
            const { default: Stripe } = await import('https://esm.sh/stripe@16?target=deno');
            const stripe = new Stripe(earlyStripeKey, { apiVersion: '2024-06-20' });
            const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
            const { data: claimed } = await db
              .from('bookings')
              .select('id')
              .eq('stripe_payment_intent_id', paymentIntentId)
              .limit(1);
            const requestedDate = typeof body?.scheduledAt === 'string' ? new Date(body.scheduledAt) : null;
            const requestedScheduledAt = requestedDate && Number.isFinite(requestedDate.getTime())
              ? requestedDate.toISOString()
              : null;
            if (
              pi.metadata?.user_id === studentId &&
              (pi.metadata?.scheduled_at !== requestedScheduledAt ||
                pi.metadata?.duration_minutes !== String(Number(body?.durationMinutes)))
            ) {
              return Response.json({ error: 'The payment does not match this session' }, { status: 400, headers: cors });
            }
            if (
              pi.metadata?.user_id === studentId &&
              typeof body?.tutorId === 'string' &&
              pi.metadata?.tutor_id === body.tutorId &&
              pi.metadata?.scheduled_at === requestedScheduledAt &&
              pi.metadata?.duration_minutes === String(Number(body?.durationMinutes)) &&
              pi.status === 'requires_capture' &&
              (claimed ?? []).length === 0
            ) {
              await stripe.paymentIntents.cancel(paymentIntentId, {}, {
                idempotencyKey: `release_unbooked_${paymentIntentId}`,
              });
              if (e.reason === 'slot_taken') {
                return Response.json({ error: SLOT_TAKEN_NOT_CHARGED }, { status: 409, headers: cors });
              }
              return Response.json(
                { error: `${e.message}. You weren’t charged.` },
                { status: e.status, headers: cors },
              );
            }
          }
        } catch (releaseErr) {
          console.error('confirm-booking: could not release unused hold after booking validation failure', String(releaseErr));
        }
      }
      throw e;
    }

    if (repeatWeeks !== undefined && new Date(resolved.scheduledAt).getTime() < Date.now() + 24 * 60 * 60 * 1000) {
      return Response.json({ error: 'Weekly sessions require the first session to be at least 24 hours away.' }, { status: 400, headers: cors });
    }

    // Verify the held PaymentIntent really covers this booking. Without this the amount
    // Stripe authorized and the amount we pay the tutor are unrelated numbers.
    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    let storedPaymentIntentId: string | null;
    // Noot credit taken off this booking (0040), and how to let the card hold go if the
    // credit can't be spent after all.
    let creditCents = 0;
    let releaseHold: (() => Promise<unknown>) | null = null;
    let storedSetupIntentId: string | null = null;
    let paymentMethodId: string | null = null;
    let holdPlacedAt: string | null = null;
    const deferred = repeatWeeks !== undefined || Boolean(setupIntentId) ||
      new Date(resolved.scheduledAt).getTime() > Date.now() + IMMEDIATE_HOLD_DAYS * 86400000;
    const adminFree = await isAdmin(userClient);
    if (adminFree) {
      if (repeatWeeks !== undefined) {
        return Response.json({ error: "Repeat weekly isn't available on this booking." }, { status: 400, headers: cors });
      }
      resolved = freeBookingFor(resolved);
      storedPaymentIntentId = null;
    } else if (deferred && stripeKey) {
      if (typeof setupIntentId !== 'string' || !setupIntentId.startsWith('seti_') || paymentIntentId) {
        return Response.json({ error: 'Save a payment method for this session first.' }, { status: 400, headers: cors });
      }
      const { default: Stripe } = await import('https://esm.sh/stripe@16?target=deno');
      const stripe = new Stripe(stripeKey, { apiVersion: '2024-06-20' });
      const setup = await stripe.setupIntents.retrieve(setupIntentId);
      const meta = setup.metadata;
      const customerId = await ownedCustomerId(stripe, db, studentId, user.email ?? '');
      const setupCustomerId = typeof setup.customer === 'string' ? setup.customer : setup.customer?.id;
      const claimed = parseCreditCents(meta?.credit_cents, resolved.amountCents);
      if (setup.status !== 'succeeded' || setup.usage !== 'off_session' ||
          setupCustomerId !== customerId || !setup.payment_method ||
          meta?.user_id !== studentId || meta?.tutor_id !== resolved.tutorId ||
          meta?.course_code !== resolved.courseCode || meta?.scheduled_at !== resolved.scheduledAt ||
          meta?.duration_minutes !== String(resolved.durationMinutes) ||
          meta?.student_fee_cents !== String(Math.round(resolved.studentFee * 100)) ||
          (repeatWeeks !== undefined && meta?.repeat_weeks !== String(repeatWeeks)) ||
          (repeatWeeks === undefined && meta?.repeat_weeks !== undefined && meta.repeat_weeks !== '') ||
          claimed === null || meta?.amount !== String(resolved.amountCents - claimed)) {
        return Response.json({ error: 'That saved payment does not match this session.' }, { status: 400, headers: cors });
      }
      const { data: reused, error: reuseError } = await db.from('bookings').select('id')
        .eq('stripe_setup_intent_id', setupIntentId).limit(1);
      if (reuseError) throw reuseError;
      if (reused?.length) return Response.json({ error: 'That payment has already been used' }, { status: 409, headers: cors });
      creditCents = claimed;
      storedSetupIntentId = setupIntentId;
      paymentMethodId = typeof setup.payment_method === 'string' ? setup.payment_method : setup.payment_method.id;
      storedPaymentIntentId = setupIntentId;
    } else if (stripeKey) {
      if (!paymentIntentId || !paymentIntentId.startsWith('pi_')) {
        return Response.json({ error: 'A completed payment is required' }, { status: 400, headers: cors });
      }
      const { default: Stripe } = await import('https://esm.sh/stripe@16?target=deno');
      const stripe = new Stripe(stripeKey, { apiVersion: '2024-06-20' });
      const pi = await stripe.paymentIntents.retrieve(paymentIntentId);

      if (pi.metadata?.user_id !== studentId) {
        return Response.json({ error: 'That payment belongs to someone else' }, { status: 403, headers: cors });
      }
      if (
        pi.metadata?.scheduled_at !== resolved.scheduledAt ||
        pi.metadata?.duration_minutes !== String(resolved.durationMinutes)
      ) {
        return Response.json({ error: 'The payment does not match this session' }, { status: 400, headers: cors });
      }
      if (pi.metadata?.tutor_id !== resolved.tutorId || pi.metadata?.course_code !== resolved.courseCode) {
        return Response.json({ error: 'That payment was for a different session' }, { status: 400, headers: cors });
      }
      // The hold is the session total (price plus student fee) minus credit. Credit is
      // re-checked against that total here and actually spent below, under a lock.
      const claimed = parseCreditCents(pi.metadata?.credit_cents, resolved.amountCents);
      if (claimed === null || pi.amount !== resolved.amountCents - claimed) {
        return Response.json({ error: 'The payment amount does not match this session' }, { status: 400, headers: cors });
      }
      creditCents = claimed;
      releaseHold = () => stripe.paymentIntents.cancel(paymentIntentId);
      // Manual capture: the hold is authorized and waiting to be captured.
      if (pi.status !== 'requires_capture') {
        return Response.json({ error: 'The payment has not been authorized yet' }, { status: 400, headers: cors });
      }
      // One hold, one booking.
      const { data: reused } = await db
        .from('bookings')
        .select('id')
        .eq('stripe_payment_intent_id', paymentIntentId)
        .limit(1);
      if ((reused ?? []).length > 0) {
        return Response.json({ error: 'That payment has already been used' }, { status: 409, headers: cors });
      }
      storedPaymentIntentId = paymentIntentId;
      holdPlacedAt = new Date(pi.created * 1000).toISOString();
    } else {
      // No Stripe configured (local/dev) — create-payment-intent returned a simulated id.
      if (repeatWeeks !== undefined &&
          (typeof setupIntentId !== 'string' || !setupIntentId.startsWith('sim_seti_'))) {
        return Response.json({ error: 'Save a payment method for this weekly series first.' }, { status: 400, headers: cors });
      }
      storedSetupIntentId = deferred ? (setupIntentId ?? 'sim_seti_' + crypto.randomUUID()) : null;
      storedPaymentIntentId = storedSetupIntentId ?? paymentIntentId ?? 'sim_pi_' + crypto.randomUUID();
      if (repeatWeeks !== undefined) paymentMethodId = 'sim_pm_' + crypto.randomUUID();
      holdPlacedAt = deferred ? null : new Date().toISOString();
      const { data: bal } = await db.rpc('credit_balance_cents', { p_user: studentId });
      creditCents = creditToApply(Number(bal ?? 0), resolved.amountCents);
    }

    // Spend the credit before the booking exists, under spend_credit's per-user lock, so one
    // balance can't pay for two bookings confirmed at the same moment.
    if (creditCents > 0) {
      const { error: spendErr } = await db.rpc('spend_credit', {
        p_user: studentId,
        p_cents: creditCents,
        p_payment_intent: storedPaymentIntentId,
      });
      if (spendErr) {
        // Same PaymentIntent already spent = a double-submit of a confirm that's going
        // through. Leave its hold alone — releasing it would cancel the real booking's payment.
        if (spendErr.code === '23505') {
          // …unless that earlier attempt died before creating the booking: then nothing will
          // ever use the spend or the hold, so give both back. 60s leaves a live winner alone.
          const { data: prior } = await db
            .from('credit_ledger')
            .select('created_at')
            .eq('payment_intent_id', storedPaymentIntentId)
            .eq('kind', 'booking_spend')
            .maybeSingle();
          const { data: booked } = await db
            .from('bookings')
            .select('id')
            .eq(storedSetupIntentId ? 'stripe_setup_intent_id' : 'stripe_payment_intent_id', storedPaymentIntentId)
            .limit(1);
          const stale = prior && Date.now() - new Date(prior.created_at as string).getTime() > 60_000;
          if (stale && (booked ?? []).length === 0) {
            const { error: backErr } = await db.from('credit_ledger').insert({
              user_id: studentId, amount_cents: creditCents, kind: 'adjustment', payment_intent_id: storedPaymentIntentId,
            });
            // 23505 = an earlier retry already gave it back.
            if (backErr && backErr.code !== '23505') console.error('confirm-booking: orphaned credit NOT returned', storedPaymentIntentId, backErr.message);
            if (releaseHold) await releaseHold().catch((e) => console.error('confirm-booking: release hold failed', String(e)));
            return Response.json(
              { error: 'That checkout didn’t finish, so you weren’t charged and your credit is back. Please book again.' },
              { status: 409, headers: cors },
            );
          }
          return Response.json({ error: 'That payment has already been used' }, { status: 409, headers: cors });
        }
        if (releaseHold) await releaseHold().catch((e) => console.error('confirm-booking: release hold failed', String(e)));
        return Response.json(
          { error: 'Your Noot credit changed since checkout, so you weren’t charged. Please book again.' },
          { status: 409, headers: cors },
        );
      }
    }

    const confirmNowMs = Date.now();
    const scheduledAtMs = new Date(resolved.scheduledAt).getTime();
    if (scheduledAtMs <= confirmNowMs) {
      if (creditCents > 0) {
        const { error: backErr } = await db.from('credit_ledger').insert({
          user_id: studentId, amount_cents: creditCents, kind: 'adjustment', payment_intent_id: storedPaymentIntentId,
        });
        if (backErr && backErr.code !== '23505') console.error('confirm-booking: credit NOT returned after expired slot', storedPaymentIntentId, backErr.message);
      }
      if (releaseHold) await releaseHold().catch((e) => console.error('confirm-booking: release hold failed', String(e)));
      return Response.json(
        { error: 'That time has already passed, so you weren’t charged. Please pick another time.' },
        { status: 400, headers: cors },
      );
    }

    const cancellationDeadline = cancellationDeadlineFor(new Date(resolved.scheduledAt)).toISOString();
    const acceptBy = acceptDeadline(confirmNowMs, scheduledAtMs).toISOString();
    let seriesId: string | null = null;

    if (repeatWeeks !== undefined) {
      const { data: series, error: seriesError } = await db.from('booking_series').insert({
        student_id: studentId,
        tutor_id: resolved.tutorId,
        subject: resolved.courseCode,
        first_scheduled_at: resolved.scheduledAt,
        duration_minutes: resolved.durationMinutes,
        session_type: sessionType,
        location: sessionType === 'video' ? null : location ?? null,
        price: resolved.price,
        student_fee: resolved.studentFee,
        platform_fee: resolved.platformFee,
        tutor_payout_amount: resolved.tutorPayout,
        weeks: repeatWeeks,
        stripe_setup_intent_id: storedSetupIntentId,
        stripe_payment_method_id: paymentMethodId,
      }).select('id').single();
      if (seriesError) {
        if (creditCents > 0) {
          const { error: backErr } = await db.from('credit_ledger').insert({
            user_id: studentId, amount_cents: creditCents, kind: 'adjustment', payment_intent_id: storedPaymentIntentId,
          });
          if (backErr && backErr.code !== '23505') console.error('confirm-booking: credit NOT returned after failed series insert', storedPaymentIntentId, backErr.message);
        }
        if (releaseHold) await releaseHold().catch((e) => console.error('confirm-booking: release hold failed', String(e)));
        throw seriesError;
      }
      seriesId = series.id;
    }

    const insertBooking = () =>
      db
        .from('bookings')
        .insert({
        student_id: studentId,
        tutor_id: resolved.tutorId,
        subject: resolved.courseCode,
        scheduled_at: resolved.scheduledAt,
        duration_minutes: resolved.durationMinutes,
        price: resolved.price,
        student_fee: resolved.studentFee,
        platform_fee: resolved.platformFee,
        tutor_payout_amount: resolved.tutorPayout,
        credit_applied: creditCents / 100,
        session_type: sessionType,
        meeting_link: null,
        location: sessionType === 'video' ? null : location ?? null,
        request_note: requestNote,
        status: 'pending',
        accept_by: acceptBy,
        cancellation_deadline: cancellationDeadline,
        refund_status: 'not_applicable',
        stripe_payment_intent_id: storedSetupIntentId ? null : storedPaymentIntentId,
        stripe_setup_intent_id: storedSetupIntentId,
        stripe_payment_method_id: paymentMethodId,
        hold_due_at: storedSetupIntentId ? new Date(new Date(resolved.scheduledAt).getTime() - 48 * 3600000).toISOString() : null,
        hold_placed_at: holdPlacedAt,
        series_id: seriesId,
        series_index: seriesId ? 0 : null,
        })
      .select('id')
      .single();

    // Two concurrent confirms can each wait on the other's exclusion-constraint tuple and
    // get aborted by the deadlock detector (40P01). The abort is transient — retry the
    // identical write once; a second 40P01 is handled like 23P01 below.
    const firstTry = await insertBooking();
    const { data: booking, error: bookingError } =
      firstTry.error?.code === '40P01' ? await insertBooking() : firstTry;

    if (bookingError) {
      if (seriesId) {
        const { error: deleteSeriesError } = await db.from('booking_series').delete().eq('id', seriesId);
        if (deleteSeriesError) console.error('confirm-booking: could not remove orphan series', seriesId, deleteSeriesError.message);
      }
      // Another confirm with this PaymentIntent got there first (bookings_one_per_payment_intent).
      // Its booking uses the hold and any credit — leave both alone.
      if (bookingError.code === '23505' && (bookingError.message.includes('bookings_one_per_payment_intent') || bookingError.message.includes('stripe_setup_intent_id'))) {
        return Response.json({ error: 'That payment has already been used' }, { status: 409, headers: cors });
      }
      // No booking, so nothing for the credit or the hold to pay for: give both back.
      if (creditCents > 0) {
        const { error: backErr } = await db
          .from('credit_ledger')
          .insert({ user_id: studentId, amount_cents: creditCents, kind: 'adjustment', payment_intent_id: storedPaymentIntentId });
        if (backErr && backErr.code !== '23505') console.error('confirm-booking: credit NOT returned after failed insert', storedPaymentIntentId, backErr.message);
      }
      if (releaseHold) await releaseHold().catch((e) => console.error('confirm-booking: release hold failed', String(e)));
      // Lost the slot to a concurrent confirm (bookings_tutor_no_overlap, 0063): the
      // credit and hold were just given back above, so say so instead of a generic error.
      // 40P01 is the same race surfacing as an un-retryable deadlock.
      if (bookingError.code === '23P01' || bookingError.code === '40P01') {
        return Response.json({ error: SLOT_TAKEN_NOT_CHARGED }, { status: 409, headers: cors });
      }
      if (
        bookingError.code === '23514' &&
        bookingError.message.includes('That wording breaks our community rules')
      ) {
        return Response.json({ error: bookingError.message }, { status: 400, headers: cors });
      }
      throw bookingError;
    }
    if (creditCents > 0) {
      // return_booking_credit also finds the spend by PaymentIntent, so a failure here is
      // logged rather than fatal.
      const { error: linkErr } = await db
        .from('credit_ledger')
        .update({ booking_id: booking.id })
        .eq('payment_intent_id', storedPaymentIntentId)
        .eq('kind', 'booking_spend');
      if (linkErr) console.error('confirm-booking: could not link credit spend', booking.id, linkErr.message);
    }

    return Response.json(
      {
        bookingId: booking.id,
        price: resolved.price,
        studentFee: resolved.studentFee,
        acceptBy,
        free: adminFree,
        ...(seriesId ? { seriesId } : {}),
      },
      { headers: cors },
    );
  } catch (e) {
    if (e instanceof BookingAgeError) {
      return Response.json(e.toBody(), { status: e.status, headers: cors });
    }
    if (e instanceof BookingError) {
      return Response.json({ error: e.message }, { status: e.status, headers: cors });
    }
    // Deliberately generic — see the note in create-payment-intent.
    console.error('confirm-booking failed', JSON.stringify(e), e);
    return Response.json(
      { error: 'Something went wrong confirming that booking. Please try again.' },
      { status: 400, headers: cors },
    );
  }
});
