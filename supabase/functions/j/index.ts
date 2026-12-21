import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { serveWithErrorReporting } from '../_shared/observability.ts';
import { dailyShareDestination, isVideoShareCode } from '../_shared/video-share.ts';

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

serveWithErrorReporting('j', async (req: Request) => {
  if (req.method !== 'GET') {
    return new Response('Method not allowed.', { status: 405, headers: { ...headers, Allow: 'GET' } });
  }
  const code = new URL(req.url).searchParams.get('c');
  const unavailable = () => new Response('This Noot call link is invalid or has expired.', { status: 404, headers });
  if (!isVideoShareCode(code)) return unavailable();

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data, error } = await db.from('video_share_links').select('join_url, expires_at')
    .eq('code', code).maybeSingle();
  if (error) return new Response('Unable to open your Noot call. Please try again.', { status: 503, headers });
  if (!data || !(Date.parse(data.expires_at) > Date.now())) return unavailable();
  const destination = dailyShareDestination(data.join_url);
  if (!destination) return unavailable();
  return new Response(null, { status: 302, headers: { ...headers, Location: destination } });
});
