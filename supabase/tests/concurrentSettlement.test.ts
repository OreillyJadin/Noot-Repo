import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { completeBooking } from '../functions/_shared/completeBooking.ts';
import { settleNoShow } from '../functions/_shared/settleNoShow.ts';
import { payoutBooking, payoutTestRuntime } from './payoutRetryFixtures.ts';

const restore = payoutTestRuntime();
after(restore);
const url = 'http://127.0.0.1:54321';
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Row = Record<string, any>;

function createConcurrentDb(initial: Partial<Row> = {}) {
  const row: Row = {
    ...payoutBooking(),
    student_id: 'student_test',
    dispute_status: 'none',
    credit_applied: 0,
    refund_percent: 0,
    refund_status: 'none',
    refunded_cents: null,
    no_show_party: null,
    completion_claimed_at: null,
    no_show_claimed_at: null,
    settlement_locked_at: null,
    settlement_lock_id: null,
    ...initial,
  };

  function matchesOr(expr: string): boolean {
    return expr.split(',').some((clause) => {
      const [col, op, val] = clause.split('.');
      if (op === 'is' && val === 'null') return row[col] === null || row[col] === undefined;
      if (op === 'lt') return row[col] != null && String(row[col]) < val;
      return false;
    });
  }

  const db = {
    from(table: string) {
      const checks: (() => boolean)[] = [];
      let patch: Row | null = null;
      const query: Record<string, any> = {
        select() { return patch ? query : query; },
        update(values: Row) { patch = values; return query; },
        eq(col: string, val: unknown) { checks.push(() => row[col] === val); return query; },
        neq(col: string, val: unknown) { checks.push(() => row[col] !== val); return query; },
        lt(col: string, val: unknown) { checks.push(() => Number(row[col]) < Number(val)); return query; },
        is(col: string, val: unknown) { checks.push(() => (val === null ? row[col] == null : row[col] === val)); return query; },
        or(expr: string) { checks.push(() => matchesOr(expr)); return query; },
        async execute(single = false) {
          if (table === 'tutor_profiles') {
            return { data: { stripe_connect_account_id: 'acct_test' }, error: null };
          }
          assert.equal(table, 'bookings');
          if (!patch) {
            const ok = checks.every((fn) => fn());
            return { data: ok ? { ...row } : null, error: null };
          }
          if (!checks.every((fn) => fn())) {
            return { data: single ? null : [], error: null };
          }
          Object.assign(row, patch);
          const out = { ...row };
          return { data: single ? out : [out], error: null };
        },
        maybeSingle() { return query.execute(true); },
        single() { return query.execute(true); },
        then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
          return query.execute(false).then(resolve, reject);
        },
      };
      return query;
    },
    rpc: async () => ({ data: null, error: null }),
  };
  return { db: db as any, row };
}

function createConcurrentStripe(cardCents = 2000) {
  let piStatus: 'requires_capture' | 'succeeded' | 'canceled' = 'requires_capture';
  const charge = { id: 'ch_concurrent', amount: cardCents, amount_captured: 0, amount_refunded: 0 };
  const transfers: Row[] = [];
  const refunds: Row[] = [];
  const cancelCalls: string[] = [];
  const captureCalls: string[] = [];

  const stripe = {
    paymentIntents: {
      retrieve: async () => {
        await delay(10);
        return {
          status: piStatus,
          amount: cardCents,
          latest_charge: piStatus === 'succeeded' ? { ...charge } : null,
        };
      },
      capture: async (_id: string, _params: unknown, opts: { idempotencyKey: string }) => {
        await delay(15);
        captureCalls.push(opts.idempotencyKey);
        piStatus = 'succeeded';
        charge.amount_captured = cardCents;
        return { status: 'succeeded', latest_charge: { ...charge } };
      },
      cancel: async (_id: string, _params: unknown, opts: { idempotencyKey: string }) => {
        await delay(15);
        cancelCalls.push(opts.idempotencyKey);
        piStatus = 'canceled';
        return { status: 'canceled' };
      },
    },
    charges: { retrieve: async () => ({ ...charge }) },
    disputes: { async *list() {} },
    refunds: {
      async *list() { yield* [...refunds]; },
      create: async (params: Row) => {
        await delay(10);
        const r = { id: `re_${refunds.length + 1}`, status: 'succeeded', ...params };
        refunds.push(r);
        charge.amount_refunded += Number(params.amount ?? 0);
        return r;
      },
    },
    transfers: {
      async *list() { yield* [...transfers]; },
      create: async (params: Row) => {
        await delay(15);
        const t = { id: `tr_${transfers.length + 1}`, reversed: false, ...params };
        transfers.push(t);
        return t;
      },
    },
  };
  return { stripe: stripe as any, transfers, refunds, cancelCalls, captureCalls, getPiStatus: () => piStatus };
}

test('concurrent completeBooking and settleNoShow(student) never double-pay the tutor', async () => {
  const { db, row } = createConcurrentDb();
  const fake = createConcurrentStripe();
  const [completed, noShow] = await Promise.all([
    completeBooking(db, url, { ...row }, fake.stripe),
    settleNoShow(db, row.id, 'student', fake.stripe),
  ]);
  const successes = [completed, noShow].filter((r) => r.status === 200);
  const conflicts = [completed, noShow].filter((r) => r.status === 409);
  assert.equal(successes.length, 1, `expected 1 winner, got complete=${completed.status}, noShow=${noShow.status}`);
  assert.equal(conflicts.length, 1);
  assert.equal(fake.transfers.length, 1, `expected 1 transfer, got ${fake.transfers.length}`);
  assert.equal(fake.captureCalls.length, 1, `expected 1 capture, got ${fake.captureCalls.length}`);
  assert.equal(row.settlement_lock_id, null);
});

test('concurrent completeBooking and settleNoShow(tutor) never both pay tutor and refund/cancel student', async () => {
  const { db, row } = createConcurrentDb();
  const fake = createConcurrentStripe();
  const [completed, noShow] = await Promise.all([
    completeBooking(db, url, { ...row }, fake.stripe),
    settleNoShow(db, row.id, 'tutor', fake.stripe),
  ]);
  const successes = [completed, noShow].filter((r) => r.status === 200);
  assert.equal(successes.length, 1, `expected 1 winner, got complete=${completed.status}, noShow=${noShow.status}`);
  if (row.status === 'completed') {
    assert.equal(fake.transfers.length, 1);
    assert.equal(fake.refunds.length, 0);
    assert.equal(fake.cancelCalls.length, 0);
  } else {
    assert.equal(row.status, 'no_show');
    assert.equal(fake.transfers.length, 0);
    assert.equal(fake.captureCalls.length, 0);
    assert.equal(fake.cancelCalls.length, 1);
  }
  assert.equal(row.settlement_lock_id, null);
});

test('completeBooking refuses to settle a flagged booking when dispute_status=none is expected', async () => {
  const { db, row } = createConcurrentDb({ dispute_status: 'flagged' });
  const fake = createConcurrentStripe();
  const result = await completeBooking(db, url, { ...row }, fake.stripe);
  assert.equal(result.status, 409);
  assert.equal(row.status, 'confirmed');
  assert.equal(fake.captureCalls.length, 0);
  assert.equal(fake.transfers.length, 0);
});

test('settleNoShow refuses to settle a flagged booking when dispute_status=none is expected', async () => {
  const { db, row } = createConcurrentDb({ dispute_status: 'flagged' });
  const fake = createConcurrentStripe();
  const result = await settleNoShow(db, row.id, 'tutor', fake.stripe);
  assert.equal(result.status, 409);
  assert.equal(row.status, 'confirmed');
  assert.equal(fake.cancelCalls.length, 0);
});
