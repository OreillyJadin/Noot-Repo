import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import type Stripe from 'https://esm.sh/stripe@16?target=deno';
import { assertPayoutReady } from './booking.ts';
import { lateCancelTutorPayoutCents } from './cancellation.ts';
import { otherOutcomeTransferExists, payTutor, type PayoutArgs } from './payouts.ts';
import { capturedRefundCents } from './refunds.ts';
import { settleTutorReversals } from './reversals.ts';
import { acquireSettlementLock, CLEAR_SETTLEMENT_LOCK_PATCH, releaseSettlementLock } from './settlementLock.ts';

export async function payLateCancelTutor(
  db: SupabaseClient,
  stripe: Stripe,
  stripeKey: string,
  bookingId: string,
  tutorId: string,
  tutorPayout: number,
  refundPercent: number,
  charge: PayoutArgs['charge'],
) {
  const { data: profile, error } = await db.from('tutor_profiles')
    .select('stripe_connect_account_id').eq('user_id', tutorId).maybeSingle();
  if (error) throw error;
  const destination = profile?.stripe_connect_account_id ?? null;
  await assertPayoutReady(stripeKey, destination);
  return payTutor({
    stripe,
    bookingId,
    destination: destination!,
    payoutCents: lateCancelTutorPayoutCents(tutorPayout, refundPercent),
    originalPayoutCents: Math.round(tutorPayout * 100),
    charge,
    idempotencyKey: `cancel_transfer_${bookingId}`,
    metadata: { booking_id: bookingId, reason: 'late_cancel', refund_percent: String(refundPercent) },
  });
}

export async function retryLateCancelPayout(
  db: SupabaseClient,
  bookingId: string,
  retryBefore: string,
  now: string,
  stripeClient?: Stripe,
): Promise<'paid' | 'skipped' | 'failed'> {
  const lock = await acquireSettlementLock(db, bookingId, { intent: 'cancelled', expectedStatus: 'cancelled' });
  if (!lock) return 'skipped';
  let finalized = false;
  try {
    // Recheck eligibility under the lease; the worker's candidate list can be stale.
    const { data: booking, error } = await db.from('bookings').update({ payout_failed_at: now })
      .eq('id', bookingId).eq('settlement_lock_id', lock.lockId)
      .eq('cancelled_from_status', 'confirmed').eq('cancelled_by_role', 'student')
      .lt('payout_failed_at', retryBefore).gt('tutor_payout_amount', 0)
      .select('tutor_id, tutor_payout_amount, refund_percent, stripe_payment_intent_id, stripe_charge_id, stripe_transfer_id')
      .maybeSingle();
    if (error) throw error;
    if (!booking) return 'skipped';
    const payout = Number(booking.tutor_payout_amount);
    const refund = Number(booking.refund_percent);
    if (!booking.stripe_payment_intent_id?.startsWith('pi_')) return 'skipped';
    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    if (!stripeKey) return 'failed';
    const stripe = stripeClient ?? new (await import('https://esm.sh/stripe@16?target=deno')).default(
      stripeKey, { apiVersion: '2024-06-20' },
    );
    const intent = await stripe.paymentIntents.retrieve(booking.stripe_payment_intent_id, { expand: ['latest_charge'] });
    const charge = intent.latest_charge;
    if (intent.status !== 'succeeded' || !charge || typeof charge === 'string'
        || (booking.stripe_charge_id && booking.stripe_charge_id !== charge.id)
        || await otherOutcomeTransferExists(stripe, bookingId, 'late_cancel')) return 'failed';

    let transferId = booking.stripe_transfer_id as string | null;
    let complete = true;
    if (lateCancelTutorPayoutCents(payout, refund)) {
      const result = await payLateCancelTutor(db, stripe, stripeKey, bookingId, booking.tutor_id, payout, refund, charge);
      transferId = result.transferId ?? transferId;
      complete = result.complete;
    }
    if (!transferId) {
      // Stripe may have created the transfer even if the earlier response was lost.
      for await (const transfer of stripe.transfers.list({ transfer_group: bookingId, limit: 100 })) {
        if (transfer.metadata?.reason !== 'late_cancel') return 'failed';
        transferId = transfer.id;
        break;
      }
    }
    if (transferId) {
      const { data: recorded, error: recordError } = await db.from('bookings')
        .update({ stripe_transfer_id: transferId, stripe_charge_id: charge.id })
        .eq('id', bookingId).eq('settlement_lock_id', lock.lockId).select('id').maybeSingle();
      if (recordError) throw recordError;
      if (!recorded) return 'failed';
      // A refund webhook can run before the transfer is recorded and find nothing to reverse.
      const reconciled = await settleTutorReversals(db, stripe, bookingId, charge.id);
      complete = complete && reconciled;
    }
    if (complete) await capturedRefundCents(stripe, charge, { rejectPending: true });
    const { error: writeError } = await db.from('bookings').update({
      ...(complete ? { payout_failed_at: null } : {}),
      ...CLEAR_SETTLEMENT_LOCK_PATCH,
    }).eq('id', bookingId).eq('settlement_lock_id', lock.lockId);
    if (writeError) throw writeError;
    finalized = true;
    return complete ? 'paid' : 'failed';
  } finally {
    if (!finalized) {
      // Retrying is always against the same terminal cancellation; the durable
      // Stripe transfer group and keys preserve any part already sent.
      await releaseSettlementLock(db, bookingId, lock.lockId, { clearIntent: lock.createdIntent });
    }
  }
}
