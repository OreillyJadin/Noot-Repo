// Edge Function: resolve-dispute.
// ⚠️ SECURITY: admin-only. Re-verifies the caller is an admin, then flags or resolves a
// booking dispute. bookings has no client write policy (0002), so this service-role function
// is the only path that sets the dispute fields.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireActiveUser, requireAdmin } from '../_shared/auth.ts';
import { logAdminAction } from '../_shared/audit.ts';
import { BookingError } from '../_shared/booking.ts';
import { completeBooking } from '../_shared/completeBooking.ts';
import { serveWithErrorReporting } from '../_shared/observability.ts';
import { settleNoShow } from '../_shared/settleNoShow.ts';
import {
  acquireSettlementLock,
  CLEAR_SETTLEMENT_LOCK_PATCH,
  releaseSettlementLock,
  settlementFlaggableFilter,
  type AcquiredSettlementLock,
} from '../_shared/settlementLock.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

serveWithErrorReporting('resolve-dispute', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return Response.json({ error: 'Not authenticated' }, { status: 401, headers: cors });

    const db = createClient(url, service);
    const inactiveResponse = await requireActiveUser(db, user.id, cors);
    if (inactiveResponse) return inactiveResponse;

    const notAdmin = await requireAdmin(userClient, cors);
    if (notAdmin) return notAdmin;

    const { bookingId, action, reason, resolution, outcome } = await req.json().catch(() => ({}));
    if (!bookingId || (action !== 'flag' && action !== 'resolve')) {
      return Response.json({ error: 'bookingId and action (flag|resolve) required' }, { status: 400, headers: cors });
    }
    if (outcome !== undefined && (
      action !== 'resolve'
      || !['tutor_no_show', 'student_no_show', 'completed'].includes(outcome)
    )) {
      return Response.json({ error: 'Invalid dispute outcome' }, { status: 400, headers: cors });
    }

    let settlementBody: Record<string, unknown> | null = null;
    let acquiredLock: AcquiredSettlementLock | null = null;
    let finalized = false;
    let stripeMutated = false;
    let preStripeFailure = false;
    try {
      if (action === 'resolve' && outcome) {
        const { data: booking, error: bookingError } = await db.from('bookings')
          .select('id, student_id, tutor_id, status, no_show_party, dispute_status, scheduled_at, duration_minutes, stripe_payment_intent_id, stripe_transfer_id, payout_failed_at, tutor_payout_amount, price, created_at')
          .eq('id', bookingId).maybeSingle();
        if (bookingError) throw bookingError;
        if (!booking) return Response.json({ error: 'booking not found' }, { status: 404, headers: cors });
        if (booking.dispute_status !== 'flagged') {
          return Response.json({ error: 'Only flagged sessions can be settled with an outcome' }, { status: 409, headers: cors });
        }

        const alreadyMatchesNoShow =
          booking.status === 'no_show'
          && ((outcome === 'tutor_no_show' && booking.no_show_party === 'tutor')
            || (outcome === 'student_no_show' && booking.no_show_party === 'student'));
        const alreadyMatchesCompleted =
          outcome === 'completed'
          && booking.status === 'completed'
          && !booking.payout_failed_at
          && (Number(booking.price) <= 0 || booking.stripe_payment_intent_id?.startsWith('sim_pi_') || !!booking.stripe_transfer_id);

        if (alreadyMatchesNoShow || alreadyMatchesCompleted) {
          const { data: updated, error: resolveErr } = await db.from('bookings').update({
            dispute_status: 'resolved',
            dispute_resolution: outcome,
            ...CLEAR_SETTLEMENT_LOCK_PATCH,
          }).eq('id', bookingId).eq('dispute_status', 'flagged')
            .select('id, dispute_status, student_id, tutor_id').maybeSingle();
          if (resolveErr) return Response.json({ error: resolveErr.message }, { status: 400, headers: cors });
          if (!updated) return Response.json({ error: 'This session is already resolved.' }, { status: 409, headers: cors });
          finalized = true;
          await logAdminAction(db, {
            actorId: user.id,
            action: 'dispute.resolve',
            targetType: 'booking',
            targetId: bookingId,
            details: {
              dispute_status: updated.dispute_status,
              resolution: resolution ?? null,
              outcome,
              student_id: updated.student_id,
              tutor_id: updated.tutor_id,
            },
          });
          return Response.json({
            ok: true,
            disputeStatus: updated.dispute_status,
            outcome,
            status: booking.status,
          }, { headers: cors });
        }

        const expectedStatus = outcome === 'completed' && booking.status === 'completed' ? 'completed' : 'confirmed';
        acquiredLock = await acquireSettlementLock(db, bookingId, {
          intent: outcome,
          expectedStatus,
          expectedDisputeStatus: 'flagged',
        });
        if (!acquiredLock) {
          return Response.json({ error: 'This session is already being settled or resolved.' }, { status: 409, headers: cors });
        }

        const extraTerminalPatch = {
          dispute_status: 'resolved',
          dispute_resolution: outcome,
        };
        const result = outcome === 'completed'
          ? await completeBooking(db, url, booking, undefined, {
            expectedDisputeStatus: 'flagged',
            heldLockId: acquiredLock.lockId,
            clearLockOnTerminal: true,
            extraTerminalPatch,
            onStripeMutated: () => { stripeMutated = true; },
          })
          : await settleNoShow(db, bookingId, outcome === 'tutor_no_show' ? 'tutor' : 'student', undefined, {
            expectedDisputeStatus: 'flagged',
            heldLockId: acquiredLock.lockId,
            clearLockOnTerminal: true,
            extraTerminalPatch,
            onStripeMutated: () => { stripeMutated = true; },
          });
        if (result.status !== 200) {
          if (result.preStripeFailure) preStripeFailure = true;
          if (result.terminalCommitted) {
            finalized = true;
            if (result.body.holdExpired === true) {
              await logAdminAction(db, {
                actorId: user.id,
                action: 'dispute.resolve',
                targetType: 'booking',
                targetId: bookingId,
                details: {
                  dispute_status: 'resolved',
                  resolution: resolution ?? null,
                  outcome: 'hold_expired',
                  hold_expired: true,
                  student_id: booking.student_id,
                  tutor_id: booking.tutor_id,
                },
              });
            } else if (result.status === 502 && outcome !== 'completed') {
              await logAdminAction(db, {
                actorId: user.id,
                action: 'dispute.resolve',
                targetType: 'booking',
                targetId: bookingId,
                details: {
                  dispute_status: 'resolved',
                  resolution: resolution ?? null,
                  outcome,
                  payout_failed: true,
                  student_id: booking.student_id,
                  tutor_id: booking.tutor_id,
                },
              });
            }
          }
          return Response.json(result.body, { status: result.status, headers: cors });
        }
        finalized = true;
        settlementBody = result.body;

        await logAdminAction(db, {
          actorId: user.id,
          action: 'dispute.resolve',
          targetType: 'booking',
          targetId: bookingId,
          details: {
            dispute_status: 'resolved',
            resolution: resolution ?? null,
            outcome,
            student_id: booking.student_id,
            tutor_id: booking.tutor_id,
          },
        });

        return Response.json({
          ok: true,
          disputeStatus: 'resolved',
          outcome,
          ...(settlementBody ?? {}),
        }, { headers: cors });
      }

      const patch = action === 'flag'
        ? { dispute_status: 'flagged', dispute_reason: reason ?? null }
        : {
          dispute_status: 'resolved',
          dispute_resolution: resolution ?? null,
        };

      let updateQuery = db.from('bookings').update(patch).eq('id', bookingId);
      if (action === 'flag') {
        updateQuery = updateQuery.or(settlementFlaggableFilter());
      }
      const { data: updated, error } = await updateQuery.select('id, dispute_status, student_id, tutor_id').maybeSingle();
      if (error) return Response.json({ error: error.message }, { status: 400, headers: cors });
      if (!updated) {
        if (action === 'flag') {
          const { data: exists } = await db.from('bookings').select('id').eq('id', bookingId).maybeSingle();
          if (exists) return Response.json({ error: 'This session is currently being settled.' }, { status: 409, headers: cors });
        }
        return Response.json({ error: 'booking not found' }, { status: 404, headers: cors });
      }
      finalized = true;

      await logAdminAction(db, {
        actorId: user.id,
        action: action === 'flag' ? 'dispute.flag' : 'dispute.resolve',
        targetType: 'booking',
        targetId: bookingId,
        details: {
          dispute_status: updated.dispute_status,
          ...(action === 'flag' ? { reason: reason ?? null } : { resolution: resolution ?? null }),
          student_id: updated.student_id,
          tutor_id: updated.tutor_id,
        },
      });

      return Response.json({
        ok: true,
        disputeStatus: updated.dispute_status,
      }, { headers: cors });
    } catch (err) {
      if (err instanceof BookingError && !stripeMutated) preStripeFailure = true;
      throw err;
    } finally {
      if (acquiredLock && !finalized) {
        await releaseSettlementLock(db, bookingId, acquiredLock.lockId, {
          clearIntent: acquiredLock.createdIntent && !stripeMutated && preStripeFailure,
        });
      }
    }
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 400, headers: cors });
  }
});
