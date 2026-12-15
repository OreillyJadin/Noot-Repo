import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { CLEAR_SETTLEMENT_LOCK_PATCH } from './settlementLock.ts';

type RefundWriteRow = { id: string; refund_percent: number; refund_status: string; refunded_cents: number | null };

export type SettlementWriteGuard = {
  disputeStatus?: 'none' | 'flagged';
  lockId?: string;
  clearLock?: boolean;
};

export async function updateConfirmedBookingRaiseOnly(
  db: SupabaseClient,
  bookingId: string,
  base: Record<string, unknown>,
  refundPercent: number,
  refundedCents: number | null = null,
  guard?: SettlementWriteGuard,
): Promise<{ data: RefundWriteRow | null; error: { message: string } | null }> {
  const refundStatus = refundPercent > 0 ? 'refunded' : 'not_refunded';
  const payload = guard?.clearLock
    ? { ...base, ...CLEAR_SETTLEMENT_LOCK_PATCH }
    : base;
  const applyGuard = <T extends { eq: (col: string, val: unknown) => T }>(query: T): T => {
    let q = query;
    if (guard?.disputeStatus) q = q.eq('dispute_status', guard.disputeStatus);
    if (guard?.lockId) q = q.eq('settlement_lock_id', guard.lockId);
    return q;
  };
  const first = refundPercent > 0
    ? await applyGuard(
      db.from('bookings')
        .update({ ...payload, refund_percent: refundPercent, refund_status: refundStatus })
        .eq('id', bookingId)
        .eq('status', 'confirmed')
        .lt('refund_percent', refundPercent),
    )
      .select('id, refund_percent, refund_status, refunded_cents')
      .maybeSingle()
    : await applyGuard(
      db.from('bookings')
        .update({ ...payload, refund_status: refundStatus })
        .eq('id', bookingId)
        .eq('status', 'confirmed')
        .neq('refund_status', 'refunded'),
    )
      .select('id, refund_percent, refund_status, refunded_cents')
      .maybeSingle();

  if (first.error) return { data: null, error: first.error };
  if (first.data) {
    if (refundedCents !== null) await raiseRefundedCents(db, bookingId, refundedCents);
    return { data: first.data, error: null };
  }

  const fallback = refundPercent > 0
    ? await applyGuard(
      db.from('bookings')
        .update({ ...payload, refund_status: refundStatus })
        .eq('id', bookingId)
        .eq('status', 'confirmed'),
    )
      .select('id, refund_percent, refund_status, refunded_cents')
      .maybeSingle()
    : await applyGuard(
      db.from('bookings')
        .update(payload)
        .eq('id', bookingId)
        .eq('status', 'confirmed'),
    )
      .select('id, refund_percent, refund_status, refunded_cents')
      .maybeSingle();

  if (fallback.data && refundedCents !== null) await raiseRefundedCents(db, bookingId, refundedCents);
  return { data: fallback.data, error: fallback.error };
}

/** Raise-only: never lowers a larger refunded_cents (e.g. one a refund webhook already wrote). */
export async function raiseRefundedCents(db: SupabaseClient, bookingId: string, cents: number): Promise<void> {
  const value = Math.max(0, Math.round(cents));
  const { error } = await db.from('bookings')
    .update({ refunded_cents: value })
    .eq('id', bookingId)
    .or(`refunded_cents.is.null,refunded_cents.lt.${value}`);
  if (error) console.error('refunded_cents update failed', bookingId, error.message);
}
