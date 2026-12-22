import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Stripe from 'https://esm.sh/stripe@16?target=deno';
import { requireActiveUser } from '../_shared/auth.ts';
import { ensureVideoRoom } from '../_shared/daily.ts';
import { serveWithErrorReporting } from '../_shared/observability.ts';
import { releaseExtensionHold } from '../_shared/sessionExtensions.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: cors });
const uuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value);

serveWithErrorReporting('session-extension', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: 'Not authenticated' }, 401);
    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const inactive = await requireActiveUser(db, user.id, cors);
    if (inactive) return inactive;
    const { action, bookingId, extensionId, minutes } = (await req.json().catch(() => null)) ?? {};
    if (!uuid(bookingId) || !['options', 'start', 'submit', 'approve', 'deny', 'abandon'].includes(action) ||
        (action === 'start' && ![30, 60].includes(minutes)) ||
        (!['options', 'start'].includes(action) && !uuid(extensionId))) {
      return json({ error: 'Invalid extension request' }, 400);
    }

    const { data: booking, error: bookingError } = await db.from('bookings')
      .select('student_id, tutor_id, price, student_fee, stripe_payment_intent_id, session_type, scheduled_at, duration_minutes, daily_room_name, meeting_link, daily_room_deleted_at')
      .eq('id', bookingId).maybeSingle();
    if (bookingError) throw bookingError;
    if (!booking || (booking.student_id !== user.id && booking.tutor_id !== user.id)) {
      return json({ error: 'Session not found' }, 404);
    }
    if ((['start', 'submit', 'abandon'].includes(action) && booking.student_id !== user.id) ||
        (['approve', 'deny'].includes(action) && booking.tutor_id !== user.id)) {
      return json({ error: 'Action not permitted' }, 403);
    }

    const isFree = Number(booking.price) === 0 && Number(booking.student_fee) === 0 && !booking.stripe_payment_intent_id;
    const key = Deno.env.get('STRIPE_SECRET_KEY');
    if (!isFree && !key) {
      return action === 'options' ? json({ options: [], request: null, durationMinutes: booking.duration_minutes }) :
        json({ error: 'Extra time is not available for this session.' }, 409);
    }
    const stripe = !isFree && key ? new Stripe(key, { apiVersion: '2024-06-20' }) : null;

    if (!isFree && stripe && (action === 'start' || action === 'submit' || action === 'approve')) {
      if (action === 'start') {
        const pi = booking.stripe_payment_intent_id;
        if (!pi?.startsWith('pi_') || (await stripe.paymentIntents.retrieve(pi)).status !== 'requires_capture') {
          return json({ error: 'The payment hold is no longer valid.' }, 409);
        }
      } else {
        const { data: extension, error } = await db.from('session_extensions')
          .select('stripe_payment_intent_id, amount_cents, status')
          .eq('id', extensionId).eq('booking_id', bookingId).maybeSingle();
        if (error) throw error;
        if (!extension?.stripe_payment_intent_id) return json({ error: 'The extra time has not been authorized.' }, 409);
        if (extension.status !== (action === 'approve' ? 'approved' : 'pending')) {
          if (extension.status !== (action === 'approve' ? 'pending' : 'authorizing')) {
            return json({ error: 'This request is no longer open.' }, 409);
          }
          const [hold, base] = await Promise.all([
            stripe.paymentIntents.retrieve(extension.stripe_payment_intent_id),
            stripe.paymentIntents.retrieve(booking.stripe_payment_intent_id),
          ]);
          if (hold.status !== 'requires_capture' || hold.amount_capturable !== extension.amount_cents ||
              hold.currency !== 'usd' || hold.livemode !== base.livemode ||
              hold.metadata.session_extension_id !== extensionId || base.status !== 'requires_capture') {
            return json({ error: 'The payment hold is no longer valid.' }, 409);
          }
        }
      }
    }

    let extendedVideoRoom = false;
    if (action === 'approve' && booking.session_type === 'video' &&
        booking.daily_room_name && booking.meeting_link && !booking.daily_room_deleted_at) {
      const { data: pendingExt, error: extErr } = await db.from('session_extensions')
        .select('minutes, status').eq('id', extensionId).eq('booking_id', bookingId).maybeSingle();
      if (extErr) throw extErr;
      if (pendingExt?.status === 'pending') {
        const nextDuration = Math.min(booking.duration_minutes + Number(pendingExt.minutes ?? 0), 480);
        await ensureVideoRoom(booking.daily_room_name, booking.scheduled_at, nextDuration, true);
        extendedVideoRoom = true;
      }
    }

    const { data, error } = await db.rpc('session_extension_action', {
      p_actor: user.id, p_booking: bookingId, p_action: action,
      ...(action === 'start' ? { p_minutes: minutes } : {}),
      ...(uuid(extensionId) ? { p_extension: extensionId } : {}),
    });
    if (error) {
      if (extendedVideoRoom && booking.daily_room_name) {
        await ensureVideoRoom(booking.daily_room_name, booking.scheduled_at, booking.duration_minutes, true)
          .catch((e) => console.error('session-extension: rollback Daily room exp failed', bookingId, String(e)));
      }
      if (error.code === 'P0002') return json({ error: 'Session not found' }, 404);
      if (error.code === '42501') return json({ error: 'Action not permitted' }, 403);
      if (error.code === 'P0001' || error.code === '23P01') {
        return json({ error: 'That request is no longer open or the time is no longer available.' }, 409);
      }
      throw error;
    }
    if ((action === 'deny' || action === 'abandon') && stripe) {
      await releaseExtensionHold(db, stripe, data.id);
    }
    if (action !== 'start') return json(data);
    if (isFree || !stripe) {
      return json({ id: data.id, amountCents: 0, clientSecret: null, authorized: true });
    }

    const { data: extension, error: readError } = await db.from('session_extensions')
      .select('amount_cents, stripe_payment_intent_id').eq('id', data.id).single();
    if (readError) throw readError;
    const hold = extension.stripe_payment_intent_id
      ? await stripe.paymentIntents.retrieve(extension.stripe_payment_intent_id)
      : await stripe.paymentIntents.create({
        amount: extension.amount_cents, currency: 'usd', capture_method: 'manual',
        payment_method_types: ['card'], metadata: { session_extension_id: data.id, booking_id: bookingId },
      }, { idempotencyKey: `session_extension_${data.id}` });
    // Always persist the Stripe id, even if expiry won while it was being created.
    const { data: attached, error: attachError } = await db.from('session_extensions')
      .update({ stripe_payment_intent_id: hold.id, hold_released_at: null })
      .eq('id', data.id).is('stripe_payment_intent_id', null).select('status').maybeSingle();
    if (attachError) throw attachError;
    const state = attached ?? (await db.from('session_extensions').select('status').eq('id', data.id).single()).data;
    if (state?.status !== 'authorizing') {
      if (state?.status === 'denied' || state?.status === 'expired') await releaseExtensionHold(db, stripe, data.id);
      return json({ error: 'This request is no longer open.' }, 409);
    }
    return json({
      id: data.id, amountCents: extension.amount_cents,
      clientSecret: hold.client_secret, authorized: hold.status === 'requires_capture',
    });
  } catch (err) {
    console.error('session-extension: request failed', err instanceof Error ? err.name : 'database error');
    return json({ error: 'Could not update extra time. Please try again.' }, 502);
  }
});
