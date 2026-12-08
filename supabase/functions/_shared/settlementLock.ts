import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Exceeds the 400s Supabase Edge Function wall-clock limit so a live
// invocation cannot lose its lease mid-settlement, while crashed ones recover.
export const SETTLEMENT_LOCK_TTL_MS = 10 * 60 * 1000;

export type SettlementIntent = 'completed' | 'student_no_show' | 'tutor_no_show' | 'cancelled';
export type CancelActor = 'student' | 'tutor';

export type SettlementLockOptions = {
  intent: SettlementIntent;
  expectedStatus?: string;
  expectedDisputeStatus?: 'none' | 'flagged';
  requireNoOpenClaims?: boolean;
  cancelActor?: CancelActor;
  cancelRefundPercent?: number;
};

export type AcquiredSettlementLock = {
  lockId: string;
  createdIntent: boolean;
  cancelActor: CancelActor | null;
  cancelRefundPercent: number | null;
};

export const CLEAR_SETTLEMENT_LOCK_PATCH = {
  settlement_locked_at: null,
  settlement_lock_id: null,
  settlement_intent: null,
  settlement_cancel_actor: null,
  settlement_cancel_refund_percent: null,
} as const;

/**
 * PostgREST `or` filter for admin dispute flagging: requires no live settlement lease
 * and forbids flagging an interrupted `cancelled` intent (which has no admin dispute
 * outcome and must be resumed via cancel-booking instead of stranded while flagged).
 */
export function settlementFlaggableFilter(now = new Date()): string {
  const staleBefore = new Date(now.getTime() - SETTLEMENT_LOCK_TTL_MS).toISOString();
  return [
    `and(settlement_locked_at.is.null,settlement_intent.is.null)`,
    `and(settlement_locked_at.is.null,settlement_intent.neq.cancelled)`,
    `and(settlement_locked_at.lt.${staleBefore},settlement_intent.is.null)`,
    `and(settlement_locked_at.lt.${staleBefore},settlement_intent.neq.cancelled)`,
  ].join(',');
}

export function settlementUnlockedFilter(now = new Date()): string {
  const staleBefore = new Date(now.getTime() - SETTLEMENT_LOCK_TTL_MS).toISOString();
  return [
    `and(settlement_locked_at.is.null,settlement_intent.is.null)`,
    `and(settlement_locked_at.lt.${staleBefore},settlement_intent.is.null)`,
  ].join(',');
}

export function settlementExistingIntentFilter(intent: SettlementIntent, now = new Date()): string {
  const staleBefore = new Date(now.getTime() - SETTLEMENT_LOCK_TTL_MS).toISOString();
  return [
    `and(settlement_locked_at.is.null,settlement_intent.eq.${intent})`,
    `and(settlement_locked_at.lt.${staleBefore},settlement_intent.eq.${intent})`,
  ].join(',');
}

/**
 * PostgREST `or` filter matching a booking whose settlement lease is unlocked/stale
 * AND whose durable `settlement_intent` is either unset or already matches `intent`.
 */
export function settlementAcquirableFilter(intent: SettlementIntent, now = new Date()): string {
  return `${settlementUnlockedFilter(now)},${settlementExistingIntentFilter(intent, now)}`;
}

/**
 * Atomically claim the exclusive settlement lease and record the chosen settlement
 * intent on a booking before touching Stripe or writing a terminal status.
 *
 * Uses a two-step conditional update so the caller knows with certainty whether it
 * created a fresh `settlement_intent` (`createdIntent: true`) or inherited one from
 * an earlier attempt (`createdIntent: false`). Inherited intents and persisted
 * cancellation terms are preserved rather than overwritten.
 */
export async function acquireSettlementLock(
  db: SupabaseClient,
  bookingId: string,
  options: SettlementLockOptions,
): Promise<AcquiredSettlementLock | null> {
  const now = new Date();
  const lockId = crypto.randomUUID();
  const expectedStatus = options.expectedStatus ?? 'confirmed';
  const expectedDisputeStatus = options.expectedDisputeStatus ?? 'none';

  const applyCommonGuards = <T extends { eq: (c: string, v: unknown) => T; is: (c: string, v: unknown) => T }>(
    query: T,
  ): T => {
    let q = query
      .eq('id', bookingId)
      .eq('status', expectedStatus)
      .eq('dispute_status', expectedDisputeStatus);
    if (options.requireNoOpenClaims) {
      q = q.is('completion_claimed_at', null).is('no_show_claimed_at', null);
    }
    return q;
  };

  // Step 1: fresh acquisition (settlement_intent IS NULL). Persist intent + cancel terms.
  const freshPatch: Record<string, unknown> = {
    settlement_locked_at: now.toISOString(),
    settlement_lock_id: lockId,
    settlement_intent: options.intent,
    ...(options.intent === 'cancelled' && options.cancelActor !== undefined
      ? {
        settlement_cancel_actor: options.cancelActor,
        settlement_cancel_refund_percent: options.cancelRefundPercent ?? null,
      }
      : {}),
  };
  const { data: fresh, error: freshErr } = await applyCommonGuards(
    db.from('bookings').update(freshPatch),
  )
    .or(settlementUnlockedFilter(now))
    .select('id, settlement_cancel_actor, settlement_cancel_refund_percent')
    .maybeSingle();
  if (freshErr) throw freshErr;
  if (fresh) {
    return {
      lockId,
      createdIntent: true,
      cancelActor: (fresh.settlement_cancel_actor as CancelActor | null | undefined) ?? null,
      cancelRefundPercent:
        fresh.settlement_cancel_refund_percent == null
          ? null
          : Number(fresh.settlement_cancel_refund_percent),
    };
  }

  // Step 2: retry / takeover of the same intent. Preserve existing intent & cancel terms.
  const { data: inherited, error: inheritedErr } = await applyCommonGuards(
    db.from('bookings').update({
      settlement_locked_at: now.toISOString(),
      settlement_lock_id: lockId,
    }),
  )
    .or(settlementExistingIntentFilter(options.intent, now))
    .select('id, settlement_cancel_actor, settlement_cancel_refund_percent')
    .maybeSingle();
  if (inheritedErr) throw inheritedErr;
  if (!inherited) return null;

  return {
    lockId,
    createdIntent: false,
    cancelActor: (inherited.settlement_cancel_actor as CancelActor | null | undefined) ?? null,
    cancelRefundPercent:
      inherited.settlement_cancel_refund_percent == null
        ? null
        : Number(inherited.settlement_cancel_refund_percent),
  };
}

/**
 * Release the settlement lease held by `lockId`.
 * Pass `clearIntent: true` ONLY when this attempt created the intent (`createdIntent: true`)
 * AND failed before any Stripe mutation was attempted.
 */
export async function releaseSettlementLock(
  db: SupabaseClient,
  bookingId: string,
  lockId: string,
  options?: { clearIntent?: boolean },
): Promise<void> {
  const patch: Record<string, null> = options?.clearIntent
    ? { ...CLEAR_SETTLEMENT_LOCK_PATCH }
    : {
      settlement_locked_at: null,
      settlement_lock_id: null,
    };
  const { error } = await db
    .from('bookings')
    .update(patch)
    .eq('id', bookingId)
    .eq('settlement_lock_id', lockId);
  if (error) console.error('settlement-lock: release failed', bookingId, error.message);
}
