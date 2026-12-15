import assert from 'node:assert/strict';
import test from 'node:test';
import { settleDueSessionExtensions } from '../functions/_shared/sessionExtensions.ts';
import { lookupChargedExtension, raiseExtensionRefund } from '../functions/_shared/sessionExtensionRefunds.ts';

test('extension refunds require a matching intent and extension ID in either Stripe mode', async () => {
  const extension = { id: 'extension', booking_id: 'booking', stripe_transfer_id: null };
  const db = {
    from(table: string) {
      assert.equal(table, 'session_extensions');
      return { select: () => ({
        eq: (column: string, id: string) => {
          assert.deepEqual([column, id], ['id', extension.id]);
          return { eq: (field: string, pi: string) => {
            assert.equal(field, 'stripe_payment_intent_id');
            return { maybeSingle: () => ({ data: pi === 'pi_extension' ? extension : null }) };
          } };
        },
      }) };
    },
  } as unknown as Parameters<typeof lookupChargedExtension>[0];
  for (const livemode of [false, true]) {
    const charge = { livemode, metadata: { session_extension_id: extension.id } };
    for (const [payment_intent, expected] of [['pi_extension', extension], ['pi_other', null]] as const) {
      assert.deepEqual(await lookupChargedExtension(db, {
        ...charge, payment_intent,
      } as Parameters<typeof lookupChargedExtension>[1]), expected);
    }
  }
});

test('extension refund writes cannot replace a larger refund', async () => {
  let recorded = 0;
  const db = {
    from(table: string) {
      assert.equal(table, 'session_extensions');
      return {
        update: ({ refunded_cents }: { refunded_cents: number }) => ({
          eq: (column: string, id: string) => {
            assert.deepEqual([column, id], ['id', 'extension']);
            return { lt: (field: string, threshold: number) => {
              assert.deepEqual([field, threshold], ['refunded_cents', refunded_cents]);
              if (recorded < threshold) recorded = refunded_cents;
              return { error: null };
            } };
          },
        }),
      };
    },
  };
  const client = db as unknown as Parameters<typeof raiseExtensionRefund>[0];
  await raiseExtensionRefund(client, 'extension', 700);
  await raiseExtensionRefund(client, 'extension', 300);
  assert.equal(recorded, 700);
});

test('settlement releases denied and cancelled extension holds, not a concurrently approved request', async () => {
  const pending = { id: 'claimed', status: 'pending' };
  const denied = { id: 'denied', status: 'denied', stripe_payment_intent_id: 'pi_denied' };
  const approved = {
    id: 'approved', status: 'approved', booking_id: 'booking', stripe_payment_intent_id: 'pi_approved',
    amount_cents: 585, payout_cents: 340,
  };
  const writes: { id: string; patch: Record<string, unknown> }[] = [];
  const cancelled: string[] = [];
  const db = {
    rpc(name: string, arg?: { p_extension: string }) {
      if (name === 'due_session_extensions') return { data: [pending, denied, approved] };
      assert.equal(name, 'expire_session_extension');
      return { data: arg?.p_extension === denied.id };
    },
    from(table: string) {
      return {
        select: () => ({
          eq: () => ({
            single: () => {
              assert.equal(table, 'bookings');
              return { data: { status: 'cancelled' } };
            },
            in: () => ({ maybeSingle: () => ({ data: denied }) }),
          }),
        }),
        update: (patch: Record<string, unknown>) => ({
          eq: (_field: string, id: string) => {
            writes.push({ id, patch });
            return { is: () => ({}), lt: () => ({}) };
          },
        }),
      };
    },
  };
  const stripe = {
    paymentIntents: {
      retrieve: (id: string) => ({ id, status: 'requires_capture' }),
      cancel: (id: string) => {
        cancelled.push(id);
        return { id, status: 'canceled' };
      },
    },
  };
  const failed = await settleDueSessionExtensions(
    db as unknown as Parameters<typeof settleDueSessionExtensions>[0],
    stripe as unknown as Parameters<typeof settleDueSessionExtensions>[1],
  );
  assert.equal(failed, 0);
  assert.deepEqual(cancelled, ['pi_denied', 'pi_approved']);
  assert.ok(writes.some(({ id, patch }) => id === approved.id && patch.refunded_cents === approved.amount_cents));
  assert.ok(writes.some(({ id, patch }) => id === denied.id && patch.hold_released_at));
  assert.ok(writes.some(({ id, patch }) => id === approved.id && patch.settled_at));
});

test('a completed booking captures only the extension hold and funds the add-on payout from its charge', async () => {
  const extension = {
    id: 'extension', status: 'approved', booking_id: 'booking', stripe_payment_intent_id: 'pi_extension',
    amount_cents: 585, payout_cents: 338,
  };
  const charge = { id: 'ch_extension', amount: 585, amount_captured: 585, amount_refunded: 0 };
  let transfer: Record<string, unknown> | undefined;
  let captured = false;
  let settled = false;
  const db = {
    rpc: () => ({ data: settled ? [] : [extension] }),
    from(table: string) {
      return {
        select: () => ({ eq: () => ({ single: () => ({
          data: table === 'bookings'
            ? { status: 'completed', tutor_id: 'tutor' }
            : { stripe_connect_account_id: 'acct_tutor' },
        }) }) }),
        update: (patch: Record<string, unknown>) => ({ eq: () => ({
          lt: () => ({}),
          is: () => {
            assert.equal(patch.stripe_transfer_id, 'tr_extension');
            settled = true;
            return {};
          },
        }) }),
      };
    },
  };
  const stripe = {
    paymentIntents: {
      retrieve: () => ({ status: 'requires_capture', id: extension.stripe_payment_intent_id }),
      capture: (id: string) => {
        assert.equal(id, extension.stripe_payment_intent_id);
        assert.equal(captured, false);
        captured = true;
        return { status: 'succeeded', latest_charge: charge };
      },
    },
    charges: { retrieve: () => charge },
    disputes: { list: () => [] },
    refunds: { list: () => [] },
    transfers: {
      list: ({ transfer_group }: { transfer_group: string }) => {
        assert.equal(transfer_group, extension.id);
        const data = transfer ? [transfer] : [];
        return Object.assign(Promise.resolve({ data }), {
          async *[Symbol.asyncIterator]() { yield* data; },
        });
      },
      create: (input: Record<string, unknown>) => {
        assert.equal(input.source_transaction, charge.id);
        assert.equal(input.amount, extension.payout_cents);
        assert.equal(input.destination, 'acct_tutor');
        assert.equal(transfer, undefined);
        transfer = { ...input, id: 'tr_extension', amount_reversed: 0 };
        return transfer;
      },
      listReversals: () => ({ data: [] }),
    },
  };
  const sweep = () => settleDueSessionExtensions(
    db as unknown as Parameters<typeof settleDueSessionExtensions>[0],
    stripe as unknown as Parameters<typeof settleDueSessionExtensions>[1],
  );
  assert.equal(await sweep(), 0);
  assert.equal(await sweep(), 0);
  assert.equal(captured, true);
  assert.equal(settled, true);
});
