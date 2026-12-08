import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Exceeds the 400s Supabase Edge Function wall-clock limit so a live
// invocation cannot lose its lease mid-settlement, while crashed ones recover.
export const SETTLEMENT_LOCK_TTL_MS = 10 * 60 * 1000;

export type SettlementIntent = 'completed' | 'student_no_show' | 'tutor_no_show' | 'cancelled';

export type SettlementLockOptions = {
  intent: SettlementIntent;
  expectedStatus?: string;
  expectedDisputeStatus?: 'none' | 'flagged';
  requireNoOpenClaims?: boolean;
};

export function settlementLeaseFreeFilter(now = new Date()): string {
  const staleBefore = new Date(now.getTime() - SETTLEMENT_LOCK_TTL_MS).toISOString();
  return `settlement_locked_at.is.null,settlement_locked_at.lt.${staleBefore}`;
}

export function settlementUnlockedFilter(now = new Date()): string {
  const staleBefore = new Date(now.getTime() - SETTLEMENT_LOCK_TTL_MS).toISOString();
  return [
    `and(settlement_locked_at.is.null,settlement_intent.is.null)`,
    `and(settlement_locked_at.lt.${staleBefore},settlement_intent.is.null)`,
  ].join(',');
}

/**
 * PostgREST `or` filter matching a booking whose settlement lease is unlocked/stale
 * AND whose durable `settlement_intent` is either unset or already matches `intent`.
 * Prevents a stale-lease takeover from switching to a conflicting outcome after
 * Stripe work may have started.
 */
export function settlementAcquirableFilter(intent: SettlementIntent, now = new Date()): string {
  const staleBefore = new Date(now.getTime() - SETTLEMENT_LOCK_TTL_MS).toISOString();
  return [
    `and(settlement_locked_at.is.null,settlement_intent.is.null)`,
    `and(settlement_locked_at.is.null,settlement_intent.eq.${intent})`,
    `and(settlement_locked_at.lt.${staleBefore},settlement_intent.is.null)`,
    `and(settlement_locked_at.lt.${staleBefore},settlement_intent.eq.${intent})`,
  ].join(',');
}

/**
 * Atomically claim the exclusive settlement lease and record the chosen settlement
 * intent on a booking before touching Stripe or writing a terminal status. Returns
 * the lock token if acquired, or null if another settlement is in flight, a different
 * outcome was already started, or the booking is no longer in the expected state.
 */
export async function acquireSettlementLock(
  db: SupabaseClient,
  bookingId: string,
  options: SettlementLockOptions,
): Promise<string | null> {
  const now = new Date();
  const lockId = crypto.randomUUID();
  const expectedStatus = options.expectedStatus ?? 'confirmed';
  const expectedDisputeStatus = options.expectedDisputeStatus ?? 'none';

  let query = db
    .from('bookings')
    .update({
      settlement_locked_at: now.toISOString(),
      settlement_lock_id: lockId,
      settlement_intent: options.intent,
    })
    .eq('id', bookingId)
    .eq('status', expectedStatus)
    .eq('dispute_status', expectedDisputeStatus)
    .or(settlementAcquirableFilter(options.intent, now));

  if (options.requireNoOpenClaims) {
    query = query.is('completion_claimed_at', null).is('no_show_claimed_at', null);
  }

  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw error;
  return data ? lockId : null;
}

/**
 * Release the settlement lease held by `lockId`.
 * Pass `clearIntent: true` ONLY when no Stripe mutation was attempted; otherwise
 * `settlement_intent` remains pinned so only a retry of the same outcome can recover.
 */
export async function releaseSettlementLock(
  db: SupabaseClient,
  bookingId: string,
  lockId: string,
  options?: { clearIntent?: boolean },
): Promise<void> {
  const patch: Record<string, null> = {
    settlement_locked_at: null,
    settlement_lock_id: null,
    ...(options?.clearIntent ? { settlement_intent: null } : {}),
  };
  const { error } = await db
    .from('bookings')
    .update(patch)
    .eq('id', bookingId)
    .eq('settlement_lock_id', lockId);
  if (error) console.error('settlementLock: release failed', bookingId, error.message);
}
