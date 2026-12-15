import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import type Stripe from 'https://esm.sh/stripe@16?target=deno';

export async function raiseExtensionRefund(db: SupabaseClient, id: string, cents: number) {
  const { error } = await db.from('session_extensions')
    .update({ refunded_cents: cents }).eq('id', id).lt('refunded_cents', cents);
  if (error) throw error;
}

export async function lookupChargedExtension(db: SupabaseClient, charge: Stripe.Charge) {
  const extensionId = charge.metadata?.session_extension_id;
  const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
  if (!extensionId || !pi || charge.livemode) return null;
  const { data, error } = await db.from('session_extensions').select('id, booking_id, stripe_transfer_id')
    .eq('id', extensionId).eq('stripe_payment_intent_id', pi).maybeSingle();
  if (error) throw error;
  return data as { id: string; booking_id: string; stripe_transfer_id: string | null } | null;
}
