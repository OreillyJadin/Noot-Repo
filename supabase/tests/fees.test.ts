// Run: pnpm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feeRateFor, splitPrice, studentFeeFor, STUDENT_FEE_RATE, VERIFIED_FEE_RATE, UNVERIFIED_FEE_RATE } from '../functions/_shared/fees.ts';

test('student service fee is 17% of the session price, rounded to cents', () => {
  assert.equal(STUDENT_FEE_RATE, 0.17);
  assert.equal(studentFeeFor(10), 1.7);
  assert.equal(studentFeeFor(35), 5.95);
  assert.equal(studentFeeFor(17.33), 2.95);
  assert.equal(studentFeeFor(0), 0);
});

test('rates: 13% verified, 30% unverified (17 points more)', () => {
  assert.equal(feeRateFor(true), 0.13);
  assert.equal(feeRateFor(false), 0.30);
  assert.equal(Math.round((UNVERIFIED_FEE_RATE - VERIFIED_FEE_RATE) * 1000), 170);
});

test('verified: $28 → $3.64 fee, $24.36 to the tutor', () => {
  assert.deepEqual(splitPrice(28, true), { platformFee: 3.64, tutorPayout: 24.36 });
});

test('unverified: $28 → $8.40 fee, $19.60 to the tutor', () => {
  assert.deepEqual(splitPrice(28, false), { platformFee: 8.4, tutorPayout: 19.6 });
});

test('fee and payout always add back up to the price, to the cent', () => {
  for (const verified of [true, false]) {
    for (let cents = 100; cents <= 30000; cents += 137) {
      const price = cents / 100;
      const { platformFee, tutorPayout } = splitPrice(price, verified);
      assert.equal(Math.round((platformFee + tutorPayout) * 100), cents, `${price} verified=${verified}`);
    }
  }
});

test('a 30-minute $25/hr session ($12.50)', () => {
  assert.deepEqual(splitPrice(12.5, true), { platformFee: 1.63, tutorPayout: 10.87 });
  assert.deepEqual(splitPrice(12.5, false), { platformFee: 3.75, tutorPayout: 8.75 });
});

test('the app’s display mirror (@noot/core pricing) matches the server exactly', async () => {
  const core = await import('../../packages/core/src/pricing.ts');
  assert.equal(core.VERIFIED_FEE_RATE, VERIFIED_FEE_RATE);
  assert.equal(core.UNVERIFIED_FEE_RATE, UNVERIFIED_FEE_RATE);
  assert.equal(core.STUDENT_FEE_RATE, STUDENT_FEE_RATE);
  for (const price of [0, 10, 17.33, 35]) {
    assert.equal(core.studentFeeFor(price), studentFeeFor(price), `${price}`);
  }
  for (const verified of [true, false]) {
    for (let cents = 100; cents <= 30000; cents += 211) {
      const price = cents / 100;
      assert.equal(core.tutorPayoutFor(price, verified), splitPrice(price, verified).tutorPayout, `${price}`);
    }
  }
});
