import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Stripe from 'https://esm.sh/stripe@16?target=deno';
import { autoCompleteBookings } from '../_shared/autoCompleteBookings.ts';
import { serveWithErrorReporting } from '../_shared/observability.ts';
import { settleDueSessionExtensions, testStripeKey } from '../_shared/sessionExtensions.ts';

serveWithErrorReporting('auto-complete-sessions', async (req: Request) => {
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceRoleKey || req.headers.get('Authorization') !== `Bearer ${serviceRoleKey}`) {
    return Response.json({ error: 'Not authorized' }, { status: 401 });
  }
  if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 });

  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, serviceRoleKey);
  const result = await autoCompleteBookings(db, url);
  const key = testStripeKey(Deno.env.get('STRIPE_SECRET_KEY'));
  const extensionFailures = key
    ? await settleDueSessionExtensions(db, new Stripe(key, { apiVersion: '2024-06-20' }))
    : 0;
  return Response.json({ ...result.body, extensionFailures }, { status: result.status });
});
