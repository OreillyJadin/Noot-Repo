import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Exceeds the 400s Supabase Edge Function wall-clock limit so a live
// invocation cannot lose its lease mid-settlement, while crashed ones recover.
export const SETTLEMENT_LOCK_TTL_MS = 10 * 60 * 1000;

export type SettlementLockOptions = {
  expectedStatus?: string;
  expectedDisputeStatus?: 'none' | 'flagged';
  requireNoOpenClaims?: boolean;
};

export function settlementUnlockedFilter(now = new Date()): string {
  const staleBefore = new Date(now.getTime() - SETTLEMENT_LOCK_TTL_MS).toISOString();
  return `settlement_locked_at.is.null,settlement_locked_at.lt.${staleBefore}`;
}

/**
 * Atomically claim the exclusive settlement lease on a booking before touching Stripe
 * or writing a terminal status. Returns the lock token if acquired, or null if another
 * settlement is in flight or the booking is no longer in the expected state.
 */
export async function acquireSettlementLock(
  db: SupabaseClient,
  bookingId: string,
  options: SettlementLockOptions = {},
): Promise<string | null> {
  const now = new Date();
  const lockId = crypto.randomUUID();
  const expectedStatus = options.expectedStatus ?? 'confirmed';
  const expectedDisputeStatus = options.expectedDisputeStatus ?? 'none';

  let query = db
    .from('bookings')
    .update({ settlement_locked_at: now.toISOString(), settlement_lock_id: lockId })
    .eq('id', bookingId)
    .eq('status', expectedStatus)
    .eq('dispute_status', expectedDisputeStatus)
    .or(settlementUnlockedFilter(now));

  if (options.requireNoOpenClaims) {
    query = query.is('completion_claimed_at', null).is('no_show_claimed_at', null);
  }

  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw error;
  return data ? lockId : null;
}

export async function releaseSettlementLock(
  db: SupabaseClient,
  bookingId: string,
  lockId: string,
): Promise<void> {
  const { error } = await db
    .from('bookings')
    .update({ settlement_locked_at: null, settlement_lock_id: null })
    .eq('id', bookingId)
    .eq('settlement_lock_id', lockId);
  if (error) console.error('settlementLock: release failed', bookingId, error.message);
}
