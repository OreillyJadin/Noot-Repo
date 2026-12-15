import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retryLateCancelPayout } from '../functions/_shared/lateCancelPayout.ts';
import { payoutDb, payoutStripe, payoutTestRuntime } from './payoutRetryFixtures.ts';

const first = '2026-12-15T10:00:00.000Z';
const firstCutoff = '2026-12-15T09:00:00.000Z';
const second = '2026-12-15T12:00:00.000Z';
const secondCutoff = '2026-12-15T11:00:00.000Z';

function cancellation() {
  const { db, booking, reversalRecords } = payoutDb();
  Object.assign(booking, {
    status: 'cancelled', cancelled_by_role: 'student', cancelled_from_status: 'confirmed',
    refund_percent: 50, payout_failed_at: '2026-12-15T08:00:00.000Z',
  });
  const stripe = payoutStripe(1000, true);
  stripe.charge.amount_captured = 500;
  return {
    booking,
    stripe,
    reversalRecords,
    retry: (before: string, now: string) => retryLateCancelPayout(db, booking.id, before, now, stripe.stripe),
  };
}

test('late-cancel payout retries send only the missing retained share after Stripe key expiry', async (t) => {
  t.after(payoutTestRuntime());
  const { booking, stripe, retry } = cancellation();
  stripe.control.failFunding = 'platform_balance';
  assert.equal(await retry(firstCutoff, first), 'failed');
  assert.equal(booking.payout_failed_at, first);
  assert.deepEqual(stripe.transfers.map(t => t.amount), [500]);
  assert.equal(await retry(firstCutoff, first), 'skipped');

  stripe.expireKeys();
  stripe.control.failFunding = '';
  assert.deepEqual((await Promise.all([retry(secondCutoff, second), retry(secondCutoff, second)])).sort(), ['paid', 'skipped']);
  assert.equal(booking.payout_failed_at, null);
  assert.equal(booking.settlement_lock_id, null);
  assert.equal(booking.stripe_transfer_id, stripe.transfers[0].id);
  assert.deepEqual(stripe.transfers.map(t => t.amount), [500, 400]);
  assert.deepEqual(stripe.attempts.map(a => a.key), [
    `cancel_transfer_${booking.id}`, `cancel_transfer_${booking.id}_balance`, `cancel_transfer_${booking.id}_balance`,
  ]);
  assert.equal(stripe.control.captureCalls, 0);
});

test('a confirmed partial refund reduces the missing balance and reverses only the excess on the existing transfer', async (t) => {
  t.after(payoutTestRuntime());
  const { booking, stripe, retry } = cancellation();
  stripe.control.failFunding = 'platform_balance';
  assert.equal(await retry(firstCutoff, first), 'failed');

  stripe.control.failFunding = '';
  stripe.control.capturedRefundCents = 200;
  Object.assign(booking, { refund_percent: 70 });
  assert.equal(await retry(secondCutoff, second), 'paid');
  assert.equal(booking.payout_failed_at, null);
  assert.deepEqual(stripe.transfers.map(transfer => transfer.amount - transfer.amount_reversed), [300, 240]);
  assert.equal(stripe.attempts.at(-1)?.key, `cancel_transfer_${booking.id}_balance_200`);
  assert.equal(stripe.transfers[1].metadata.refund_baseline_cents, '200');

  stripe.expireKeys();
  stripe.transfers.reverse(); // Stripe can list the newer balance transfer first.
  booking.payout_failed_at = first;
  assert.equal(await retry(secondCutoff, second), 'paid');
  assert.equal(stripe.attempts.length, 3);
  assert.equal(stripe.reversalAttempts.length, 1);
  assert.equal(booking.payout_failed_at, null);
});

test('a pending refund cannot reduce and close a retry if the refund may still fail', async (t) => {
  t.after(payoutTestRuntime());
  const { booking, stripe, retry } = cancellation();
  stripe.control.capturedRefundCents = 200;
  stripe.control.refundStatus = 'pending';
  assert.equal(await retry(firstCutoff, first), 'failed');
  assert.equal(booking.payout_failed_at, first);
  assert.deepEqual(stripe.transfers, []);

  stripe.control.refundStatus = 'failed';
  assert.equal(await retry(secondCutoff, second), 'paid');
  assert.equal(booking.payout_failed_at, null);
  assert.deepEqual(stripe.transfers.map(transfer => transfer.amount), [500, 400]);
});

test('refund during transfer creation is reconciled after recording the transfer and before clearing failure', async (t) => {
  t.after(payoutTestRuntime());
  const { booking, stripe, reversalRecords, retry } = cancellation();
  stripe.control.beforeTransfer = () => {
    assert.equal(booking.stripe_transfer_id, null); // The webhook would skip transfer reversal here.
    stripe.control.capturedRefundCents = 500;
    Object.assign(booking, { refund_percent: 100 });
  };
  stripe.control.failReversal = true;
  assert.equal(await retry(firstCutoff, first), 'failed');
  assert.equal(booking.stripe_transfer_id, stripe.transfers[0].id);
  assert.equal(booking.payout_failed_at, first);
  assert.deepEqual([...reversalRecords.values()].map(row => row.status), ['failed', 'failed']);

  stripe.control.failReversal = false;
  assert.equal(await retry(secondCutoff, second), 'paid');
  assert.equal(booking.payout_failed_at, null);
  assert.deepEqual(stripe.transfers.map(t => t.amount - t.amount_reversed), [0, 0]);
  assert.equal(stripe.attempts.length, 2);
  assert.deepEqual([...reversalRecords.values()].map(row => row.status), ['reversed', 'reversed']);
  assert.deepEqual(stripe.reversalAttempts.slice(0, 2), stripe.reversalAttempts.slice(2));
});
