import assert from 'node:assert/strict';
import type { completeBooking } from '../functions/_shared/completeBooking.ts';

type Params = Record<string, any>;

export function payoutStripe(cardCents = 2000, captured = false) {
  const charge = { id: 'ch_test_session', amount: cardCents, amount_captured: captured ? cardCents : 0, amount_refunded: 0 };
  const transfers: Params[] = [];
  const keys = new Map<string, Params>();
  const attempts: { key: string; params: Params }[] = [];
  const reversalAttempts: string[] = [];
  const control = {
    failFunding: '', loseResponse: false, captureCalls: 0, dispute: false, capturedRefundCents: 0,
    beforeTransfer: () => {}, failReversal: false, refundStatus: 'succeeded',
  };
  const stripe = {
    paymentIntents: {
      retrieve: async () => ({ status: charge.amount_captured ? 'succeeded' : 'requires_capture', latest_charge: charge }),
      capture: async (_id: string, _params: unknown, options: { idempotencyKey: string }) => {
        assert(options.idempotencyKey.startsWith('capture_'));
        control.captureCalls++;
        charge.amount_captured = cardCents;
        return { status: 'succeeded', latest_charge: charge };
      },
    },
    charges: { retrieve: async () => charge },
    disputes: { async *list() { if (control.dispute) yield { id: 'dp_test', status: 'needs_response' }; } },
    refunds: { async *list() {
      if (control.capturedRefundCents > 0) {
        yield { id: 're_race', created: 1, amount: control.capturedRefundCents, status: control.refundStatus,
          balance_transaction: { reporting_category: 'refund' } };
      }
    } },
    transfers: {
      list() {
        const data = [...transfers];
        return Object.assign(Promise.resolve({ data }), { async *[Symbol.asyncIterator]() { yield* data; } });
      },
      listReversals: async (id: string) => ({ data: transfers.find(t => t.id === id)!.reversals }),
      createReversal: async (id: string, params: Params, options: { idempotencyKey: string }) => {
        reversalAttempts.push(options.idempotencyKey);
        if (control.failReversal) throw new Error('Stubbed reversal failure');
        if (keys.has(options.idempotencyKey)) return keys.get(options.idempotencyKey)!;
        const transfer = transfers.find(t => t.id === id)!;
        const reversal = { id: `trr_${id}`, ...params };
        transfer.reversals.push(reversal);
        transfer.amount_reversed += params.amount;
        keys.set(options.idempotencyKey, reversal);
        return reversal;
      },
      create: async (params: Params, options: { idempotencyKey: string }) => {
        attempts.push({ key: options.idempotencyKey, params });
        if (keys.has(options.idempotencyKey)) return keys.get(options.idempotencyKey)!;
        if (control.failFunding === params.metadata.funding) throw new Error('Stubbed transfer failure');
        control.beforeTransfer();
        const transfer = {
          id: `tr_test_${transfers.length + 1}`, source_transaction: null, reversed: false,
          reversals: [], amount_reversed: 0, created: transfers.length, ...params,
        };
        transfers.push(transfer);
        keys.set(options.idempotencyKey, transfer);
        if (control.loseResponse) {
          control.loseResponse = false;
          throw new Error('Stubbed lost transfer response');
        }
        return transfer;
      },
    },
  } as unknown as NonNullable<Parameters<typeof completeBooking>[3]>;
  return { stripe, charge, transfers, attempts, reversalAttempts, control, expireKeys: () => keys.clear() };
}

export function payoutBooking() {
  return {
    id: 'booking_test', tutor_id: 'tutor_test', status: 'confirmed', dispute_status: 'none',
    scheduled_at: new Date(Date.now() - 3 * 3600_000).toISOString(), duration_minutes: 60,
    stripe_payment_intent_id: 'pi_test_session', tutor_payout_amount: 18, price: 20,
    stripe_transfer_id: null as string | null, payout_failed_at: null as string | null,
    stripe_charge_id: null as string | null,
    settlement_locked_at: null as string | null, settlement_lock_id: null as string | null,
    settlement_intent: null as string | null,
  };
}

export function payoutDb() {
  const booking = payoutBooking();
  const control = { failWrite: false };
  const reversalRecords = new Map<string, Params>();
  const matchesAtom = (clause: string) => {
    const [col, op, ...rest] = clause.split('.');
    const val = rest.join('.');
    const cur = (booking as Params)[col];
    if (op === 'is' && val === 'null') return cur == null;
    if (op === 'eq') return cur === val;
    if (op === 'lt') return cur != null && String(cur) < val;
    return false;
  };
  const splitTopLevel = (expr: string) => {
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
  const matchesOr = (expr: string) => splitTopLevel(expr).some((part) => {
    if (part.startsWith('and(') && part.endsWith(')')) {
      return splitTopLevel(part.slice(4, -1)).every(matchesAtom);
    }
    return matchesAtom(part);
  });
  const db = {
    from(table: string) {
      const checks: (() => boolean)[] = [];
      let patch: Params | null = null;
      const query: Params = {
        update(values: Params) { patch = values; return query; },
        async upsert(values: Params) {
          assert.equal(table, 'tutor_transfer_reversals');
          reversalRecords.set(`${values.stripe_refund_id}/${values.stripe_transfer_id}`, values);
          return { error: null };
        },
        eq(column: string, value: unknown) { checks.push(() => (booking as Params)[column] === value); return query; },
        lt(column: string, value: string | number) {
          checks.push(() => (booking as Params)[column] != null && (booking as Params)[column] < value);
          return query;
        },
        gt(column: string, value: number) { checks.push(() => (booking as Params)[column] > value); return query; },
        is(column: string, value: unknown) { checks.push(() => (value === null ? (booking as Params)[column] == null : (booking as Params)[column] === value)); return query; },
        or(expr: string) { checks.push(() => matchesOr(expr)); return query; },
        select() { return query; },
        maybeSingle: async () => {
          if (table === 'tutor_profiles') return { data: { stripe_connect_account_id: 'acct_test' }, error: null };
          const res = await query.execute();
          return { data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data, error: res.error };
        },
        execute: async () => {
          assert.equal(table, 'bookings');
          if (control.failWrite && patch && 'status' in patch) {
            control.failWrite = false;
            return { data: null, error: new Error('Stubbed database failure') };
          }
          if (!checks.every((fn) => fn())) return { data: [], error: null };
          Object.assign(booking, patch);
          return { data: [{ ...booking }], error: null };
        },
        then(resolve: (result: unknown) => unknown, reject: (error: unknown) => unknown) { return query.execute().then(resolve, reject); },
      };
      return query;
    },
  } as unknown as Parameters<typeof completeBooking>[0];
  return { db, booking, control, reversalRecords };
}

export function payoutTestRuntime() {
  const deno = Object.getOwnPropertyDescriptor(globalThis, 'Deno');
  const originalFetch = globalThis.fetch;
  Object.defineProperty(globalThis, 'Deno', { configurable: true, value: { env: {
    get: (key: string) => key === 'STRIPE_SECRET_KEY' ? 'sk_test_stub' : 'local_stub',
  } } });
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === 'api.stripe.com') {
      assert(url.pathname.startsWith('/v2/core/accounts/acct_test'));
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer sk_test_stub');
      return Response.json({ configuration: { recipient: { capabilities: { stripe_balance: {
        stripe_transfers: { status: 'active' }, payouts: { status: 'active' },
      } } } } });
    }
    if (url.pathname.endsWith('/award-referral-bonus')) return Response.json({ ok: true });
    assert.equal(url.origin, 'http://127.0.0.1:54321', 'Only local Supabase traffic is permitted');
    return originalFetch(input, init);
  };
  return () => {
    globalThis.fetch = originalFetch;
    if (deno) Object.defineProperty(globalThis, 'Deno', deno);
    else Reflect.deleteProperty(globalThis, 'Deno');
  };
}
