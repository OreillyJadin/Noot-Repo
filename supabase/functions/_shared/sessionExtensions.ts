import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import type Stripe from 'https://esm.sh/stripe@16?target=deno';
import { payTutor } from './payouts.ts';
import { capturedRefundCents, chargeRefundedCents, refundOwedCents } from './refunds.ts';
import { raiseExtensionRefund } from './sessionExtensionRefunds.ts';
import { settleTutorReversals } from './reversals.ts';

export async function releaseExtensionHold(db: SupabaseClient, stripe: Stripe, id: string) {
  const { data, error } = await db.from('session_extensions')
    .select('stripe_payment_intent_id, hold_released_at').eq('id', id).in('status', ['denied', 'expired']).maybeSingle();
  if (error) throw error;
  if (!data?.stripe_payment_intent_id || data.hold_released_at) return;
  const hold = await stripe.paymentIntents.retrieve(data.stripe_payment_intent_id);
  if (hold.status !== 'canceled') {
    await stripe.paymentIntents.cancel(hold.id, {}, { idempotencyKey: `release_extension_${id}` });
  }
  const { error: writeError } = await db.from('session_extensions')
    .update({ hold_released_at: new Date().toISOString() }).eq('id', id).is('hold_released_at', null);
  if (writeError) throw writeError;
}

type Extension = {
  id: string;
  booking_id: string;
  stripe_payment_intent_id: string | null;
  amount_cents: number;
  payout_cents: number;
  status: string;
};

async function settleApproved(db: SupabaseClient, stripe: Stripe, extension: Extension) {
  const { id, booking_id: bookingId } = extension;
  const { data: booking, error } = await db.from('bookings').select('status, tutor_id')
    .eq('id', bookingId).single();
  if (error) throw error;
  if (!['completed', 'cancelled', 'no_show'].includes(booking.status)) return;
  if (extension.amount_cents === 0 && !extension.stripe_payment_intent_id) {
    const { error: updateError } = await db.from('session_extensions').update({
      settled_at: new Date().toISOString(),
    }).eq('id', id).is('settled_at', null);
    if (updateError) throw updateError;
    return;
  }
  if (!extension.stripe_payment_intent_id) {
    throw new Error('Paid extension is missing a Stripe payment intent');
  }
  // Extra time is only owed for a completed session. The original booking keeps its own
  // cancellation/no-show terms and credits; those do not apply to time never delivered.
  const shouldCapture = booking.status === 'completed';
  let intent = await stripe.paymentIntents.retrieve(extension.stripe_payment_intent_id, { expand: ['latest_charge'] });
  if (intent.status === 'requires_capture') {
    intent = shouldCapture
      ? await stripe.paymentIntents.capture(intent.id, { expand: ['latest_charge'] }, { idempotencyKey: `capture_extension_${id}` })
      : await stripe.paymentIntents.cancel(intent.id, {}, { idempotencyKey: `release_extension_${id}` });
  }
  let transferId: string | null = null;
  if (intent.status === 'canceled') {
    await raiseExtensionRefund(db, id, extension.amount_cents);
  } else if (intent.status === 'succeeded' && intent.latest_charge) {
    const charge = typeof intent.latest_charge === 'string'
      ? await stripe.charges.retrieve(intent.latest_charge) : intent.latest_charge;
    const refunded = await capturedRefundCents(stripe, charge);
    if (shouldCapture) {
      const { data: profile, error: profileError } = await db.from('tutor_profiles')
        .select('stripe_connect_account_id').eq('user_id', booking.tutor_id).single();
      if (profileError) throw profileError;
      if (!profile.stripe_connect_account_id) throw new Error('Tutor has no payout destination');
      const payout = await payTutor({
        stripe, bookingId: id, destination: profile.stripe_connect_account_id,
        payoutCents: extension.payout_cents, originalPayoutCents: extension.payout_cents, charge,
        idempotencyKey: `transfer_extension_${id}`,
        metadata: { booking_id: bookingId, session_extension_id: id },
      });
      if (!payout.complete) throw new Error('Extension payout is incomplete');
      transferId = payout.transferId;
      if (transferId) {
        // A refund webhook can run before the new transfer is visible.
        await settleTutorReversals(db, stripe, bookingId, charge.id, undefined, { id, stripe_transfer_id: transferId });
      }
    } else {
      const owed = refundOwedCents(charge, refunded, 100);
      if (owed > 0) {
        await stripe.refunds.create({ charge: charge.id, amount: owed, metadata: { session_extension_id: id } },
          { idempotencyKey: `refund_extension_${id}` });
      }
    }
    await raiseExtensionRefund(db, id, chargeRefundedCents(charge, refunded));
  } else {
    throw new Error('Extension authorization has an unexpected status');
  }
  const { error: updateError } = await db.from('session_extensions').update({
    settled_at: new Date().toISOString(),
    stripe_transfer_id: transferId,
    ...(intent.status === 'canceled' ? { hold_released_at: new Date().toISOString() } : {}),
  }).eq('id', id).is('settled_at', null);
  if (updateError) throw updateError;
}

export async function settleDueSessionExtensions(db: SupabaseClient, stripe: Stripe) {
  const { data, error } = await db.rpc('due_session_extensions');
  if (error) throw error;
  let failed = 0;
  for (const extension of (data ?? []) as Extension[]) {
    try {
      const { error: attemptError } = await db.from('session_extensions')
        .update({ last_attempt_at: new Date().toISOString() }).eq('id', extension.id);
      if (attemptError) throw attemptError;
      if (extension.status === 'approved') {
        await settleApproved(db, stripe, extension);
      } else {
        const { data: expired, error: expireError } = await db.rpc('expire_session_extension', { p_extension: extension.id });
        if (expireError) throw expireError;
        if (expired) await releaseExtensionHold(db, stripe, extension.id);
      }
    } catch {
      failed += 1;
      console.error('auto-complete-sessions: extension settlement failed', extension.id);
    }
  }
  return failed;
}
