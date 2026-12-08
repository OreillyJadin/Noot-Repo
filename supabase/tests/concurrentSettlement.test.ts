import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { autoCompleteBookings } from '../functions/_shared/autoCompleteBookings.ts';
import { completeBooking } from '../functions/_shared/completeBooking.ts';
import { settleNoShow } from '../functions/_shared/settleNoShow.ts';
import {
  acquireSettlementLock,
  SETTLEMENT_LOCK_TTL_MS,
  settlementLeaseFreeFilter,
  settlementUnlockedFilter,
} from '../functions/_shared/settlementLock.ts';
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
    scheduled_end: new Date(Date.now() - 50 * 3600_000).toISOString(),
    session_type: 'in_person',
    daily_room_name: null,
    hold_placed_at: null,
    created_at: new Date(Date.now() - 52 * 3600_000).toISOString(),
    dispute_status: 'none',
    dispute_resolution: null,
    credit_applied: 0,
    refund_percent: 0,
    refund_status: 'none',
    refunded_cents: null,
    no_show_party: null,
    no_show_claim_party: null,
    no_show_claimed_at: null,
    no_show_contested_at: null,
    completion_claimed_at: null,
    completion_objected_at: null,
    settlement_locked_at: null,
    settlement_lock_id: null,
    settlement_intent: null,
    ...initial,
  };

  const splitTopLevel = (expr: string): string[] => {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < expr.length; i++) {
      if (expr[i] === '(') depth++;
      else if (expr[i] === ')') depth--;
      else if (expr[i] === ',' && depth === 0) {
        parts.push(expr.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(expr.slice(start));
    return parts;
  };

  const matchesAtom = (clause: string): boolean => {
    const [col, op, ...rest] = clause.split('.');
    const val = rest.join('.');
    const cur = row[col];
    if (op === 'is' && val === 'null') return cur === null || cur === undefined;
    if (op === 'eq') return cur === val;
    if (op === 'lt') return cur != null && String(cur) < val;
    if (op === 'lte') return cur != null && String(cur) <= val;
    if (op === 'not') return true;
    return false;
  };

  function matchesOr(expr: string): boolean {
    return splitTopLevel(expr).some((part) => {
      if (part.startsWith('and(') && part.endsWith(')')) {
        return splitTopLevel(part.slice(4, -1)).every(matchesAtom);
      }
      return matchesAtom(part);
    });
  }

  const db = {
    from(table: string) {
      const checks: (() => boolean)[] = [];
      let patch: Row | null = null;
      const query: Record<string, any> = {
        select() { return query; },
        update(values: Row) { patch = values; return query; },
        eq(col: string, val: unknown) { checks.push(() => row[col] === val); return query; },
        neq(col: string, val: unknown) { checks.push(() => row[col] !== val); return query; },
        lt(col: string, val: unknown) { checks.push(() => Number(row[col]) < Number(val)); return query; },
        lte(col: string, val: unknown) { checks.push(() => row[col] != null && String(row[col]) <= String(val)); return query; },
        gt(col: string, val: unknown) { checks.push(() => Number(row[col]) > Number(val)); return query; },
        like(col: string, pattern: string) {
          checks.push(() => typeof row[col] === 'string' && row[col].startsWith(pattern.replace(/%$/, '')));
          return query;
        },
        not(col: string, op: string, val: unknown) {
          checks.push(() => (op === 'is' && val === null ? row[col] != null : true));
          return query;
        },
        in() { return query; },
        order() { return query; },
        limit() { return query; },
        is(col: string, val: unknown) { checks.push(() => (val === null ? row[col] == null : row[col] === val)); return query; },
        or(expr: string) { checks.push(() => matchesOr(expr)); return query; },
        async execute(single = false) {
          if (table === 'tutor_profiles') {
            return { data: { stripe_connect_account_id: 'acct_test' }, error: null };
          }
          if (table === 'users') {
            return { data: [{ id: row.tutor_id, status: 'active', deleted_at: null }], error: null };
          }
          assert.equal(table, 'bookings');
          if (!patch) {
            const ok = checks.every((fn) => fn());
            if (single) return { data: ok ? { ...row } : null, error: null };
            return { data: ok ? [{ ...row }] : [], error: null };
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

function createConcurrentStripe(options: { cardCents?: number; failTransfer?: boolean; failCancel?: boolean } = {}) {
  const cardCents = options.cardCents ?? 2000;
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
        if (options.failCancel) throw new Error('Stubbed Stripe cancel failure');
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
        if (options.failTransfer) throw new Error('Stubbed Stripe transfer failure');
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
  assert.equal(row.settlement_intent, null);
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
  assert.equal(row.settlement_intent, null);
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

test('stale-lease takeover cannot switch to a different settlement outcome once intent is persisted', async () => {
  const { db, row } = createConcurrentDb({ dispute_status: 'flagged' });
  const fake = createConcurrentStripe();

  // First admin worker acquires lock for 'completed' and pauses past lease expiry.
  const firstLock = await acquireSettlementLock(db, row.id, {
    intent: 'completed',
    expectedDisputeStatus: 'flagged',
  });
  assert.ok(firstLock);
  assert.equal(row.settlement_intent, 'completed');
  row.settlement_locked_at = new Date(Date.now() - SETTLEMENT_LOCK_TTL_MS - 5_000).toISOString();

  // Second worker tries a conflicting outcome ('tutor_no_show') after lease expiry -> rejected!
  const conflicting = await settleNoShow(db, row.id, 'tutor', fake.stripe, {
    expectedDisputeStatus: 'flagged',
  });
  assert.equal(conflicting.status, 409);
  assert.equal(fake.cancelCalls.length, 0);
  assert.equal(row.settlement_intent, 'completed');

  // Same outcome ('completed') CAN take over the expired lease and finish cleanly.
  const resumed = await completeBooking(db, url, { ...row }, fake.stripe, {
    expectedDisputeStatus: 'flagged',
  });
  assert.equal(resumed.status, 200);
  assert.equal(row.status, 'completed');
  assert.equal(row.settlement_intent, null);
  assert.equal(row.settlement_lock_id, null);
});

test('autoCompleteBookings checks claim predicates atomically when acquiring the settlement lock', async () => {
  const { db, row } = createConcurrentDb();
  let completeCalled = 0;

  // Intercept: as soon as the fallback SELECT returns, simulate a student no-show claim landing
  // before the atomic attendance+lock UPDATE runs.
  const wrappedDb = {
    from(table: string) {
      const q = db.from(table);
      const origUpdate = q.update.bind(q);
      q.update = (values: Row) => {
        if (table === 'bookings' && 'settlement_lock_id' in values) {
          row.no_show_claimed_at = new Date().toISOString();
          row.no_show_claim_party = 'tutor';
        }
        return origUpdate(values);
      };
      return q;
    },
    rpc: db.rpc,
  };

  await autoCompleteBookings(wrappedDb as any, url, async () => {
    completeCalled++;
    return { status: 200, body: { status: 'completed' } };
  });

  assert.equal(completeCalled, 0, 'completeBooking must not run if a no-show claim landed');
  assert.equal(row.status, 'confirmed');
  assert.equal(row.settlement_lock_id, null);
});

test('settleNoShow with extraTerminalPatch commits dispute_status=resolved atomically even on payout failure', async () => {
  const { db, row } = createConcurrentDb({ dispute_status: 'flagged' });
  const fake = createConcurrentStripe({ failTransfer: true });

  const lockId = await acquireSettlementLock(db, row.id, {
    intent: 'student_no_show',
    expectedDisputeStatus: 'flagged',
  });
  assert.ok(lockId);

  const result = await settleNoShow(db, row.id, 'student', fake.stripe, {
    expectedDisputeStatus: 'flagged',
    heldLockId: lockId,
    clearLockOnTerminal: true,
    extraTerminalPatch: { dispute_status: 'resolved', dispute_resolution: 'student_no_show' },
  });

  assert.equal(result.status, 502);
  assert.equal(row.status, 'no_show');
  assert.equal(row.no_show_party, 'student');
  assert.equal(row.dispute_status, 'resolved');
  assert.equal(row.dispute_resolution, 'student_no_show');
  assert.ok(row.payout_failed_at);
  assert.equal(row.settlement_lock_id, null);
  assert.equal(row.settlement_intent, null);
});

test('failed Stripe cancel pins settlement_intent so conflicting outcomes cannot run on retry', async () => {
  const { db, row } = createConcurrentDb();
  const failingStripe = createConcurrentStripe({ failCancel: true });

  const failed = await settleNoShow(db, row.id, 'tutor', failingStripe.stripe);
  assert.equal(failed.status, 400);
  assert.equal(row.status, 'confirmed');
  assert.equal(row.settlement_lock_id, null);
  assert.equal(row.settlement_intent, 'tutor_no_show');

  // Conflicting completion cannot steal the booking after tutor_no_show touched Stripe.
  const okStripe = createConcurrentStripe();
  const conflicting = await completeBooking(db, url, { ...row }, okStripe.stripe);
  assert.equal(conflicting.status, 409);
  assert.equal(okStripe.captureCalls.length, 0);

  // Retrying the same outcome succeeds and clears intent.
  const retried = await settleNoShow(db, row.id, 'tutor', okStripe.stripe);
  assert.equal(retried.status, 200);
  assert.equal(row.status, 'no_show');
  assert.equal(row.settlement_intent, null);
});

test('disputed completeBooking keeps dispute_status=flagged on payout failure so admin can retry', async () => {
  const { db, row } = createConcurrentDb({ dispute_status: 'flagged' });
  const failingStripe = createConcurrentStripe({ failTransfer: true });

  const lockId = await acquireSettlementLock(db, row.id, {
    intent: 'completed',
    expectedDisputeStatus: 'flagged',
  });
  assert.ok(lockId);

  const failed = await completeBooking(db, url, { ...row }, failingStripe.stripe, {
    expectedDisputeStatus: 'flagged',
    heldLockId: lockId,
    clearLockOnTerminal: true,
    extraTerminalPatch: { dispute_status: 'resolved', dispute_resolution: 'completed' },
  });
  assert.equal(failed.status, 502);
  assert.equal(row.status, 'completed');
  assert.equal(row.dispute_status, 'flagged');
  assert.ok(row.payout_failed_at);
  assert.equal(row.settlement_lock_id, null);
  assert.equal(row.settlement_intent, null);
});

test('settlementUnlockedFilter blocks claim opening when settlement_intent is pinned', async () => {
  const { db, row } = createConcurrentDb({ settlement_intent: 'cancelled' });
  const { data } = await db.from('bookings')
    .update({ completion_claimed_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('status', 'confirmed')
    .eq('dispute_status', 'none')
    .or(settlementUnlockedFilter())
    .select('id')
    .maybeSingle();
  assert.equal(data, null);
  assert.equal(row.completion_claimed_at, null);
});

test('settlementLeaseFreeFilter allows admin flagging after lease expiry even with pinned settlement_intent', async () => {
  const stale = new Date(Date.now() - SETTLEMENT_LOCK_TTL_MS - 5_000).toISOString();
  const { db, row } = createConcurrentDb({
    settlement_locked_at: stale,
    settlement_lock_id: 'old-lock',
    settlement_intent: 'student_no_show',
  });
  const { data } = await db.from('bookings')
    .update({ dispute_status: 'flagged', dispute_reason: 'Admin recovery' })
    .eq('id', row.id)
    .or(settlementLeaseFreeFilter())
    .select('id')
    .maybeSingle();
  assert.ok(data);
  assert.equal(row.dispute_status, 'flagged');
  assert.equal(row.settlement_intent, 'student_no_show');
});
