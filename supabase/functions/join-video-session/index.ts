import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireActiveUser } from '../_shared/auth.ts';
import { applyRoomAccess, videoJoinUrl, videoTokenExp, videoWindow } from '../_shared/daily.ts';
import { serveWithErrorReporting } from '../_shared/observability.ts';
import { newVideoShareCode } from '../_shared/video-share.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};
serveWithErrorReporting('join-video-session', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await client.auth.getUser();
    if (!user) return Response.json({ error: 'Not authenticated' }, { status: 401, headers: cors });
    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const inactive = await requireActiveUser(db, user.id, cors);
    if (inactive) return inactive;
    const { bookingId, device, shortLink } = await req.json().catch(() => ({}));
    if (device !== undefined && device !== 'phone' && device !== 'computer') {
      return Response.json({ error: "device must be 'phone' or 'computer'" }, { status: 400, headers: cors });
    }
    if (shortLink !== undefined && (shortLink !== true || device !== 'computer')) {
      return Response.json({ error: 'Short links are only available for computer access' }, { status: 400, headers: cors });
    }
    if (typeof bookingId !== 'string' || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(bookingId)) {
      return Response.json({ error: 'A valid bookingId is required' }, { status: 400, headers: cors });
    }
    const { data: b, error } = await db.from('bookings').select('*').eq('id', bookingId).maybeSingle();
    if (error) throw error;
    if (!b || (b.student_id !== user.id && b.tutor_id !== user.id)) {
      return Response.json({ error: 'Only session participants can join' }, { status: 403, headers: cors });
    }
    const window = videoWindow(b.scheduled_at, b.duration_minutes);
    const now = Date.now() / 1000;
    if (b.session_type !== 'video' || b.status !== 'confirmed' || !b.daily_room_name || !b.meeting_link ||
      !b.video_link_sent_at || b.daily_room_deleted_at || now < window.nbf || now > window.exp) {
      return Response.json({ error: "Your video link isn't ready yet" }, { status: 409, headers: cors });
    }
    const { data: profile, error: profileError } = await db.from('users').select('first_name').eq('id', user.id).single();
    if (profileError) throw profileError;
    try {
      await applyRoomAccess(b.daily_room_name);
    } catch (error) {
      console.error('join-video-session: could not apply room access', String(error));
    }
    const tokenExp = videoTokenExp(b.scheduled_at, b.duration_minutes);
    const joinUrl = await videoJoinUrl(
      b.meeting_link,
      b.daily_room_name,
      user.id,
      profile.first_name || 'Noot participant',
      tokenExp,
      device,
    );
    if (shortLink) {
      const code = newVideoShareCode();
      const { error } = await db.from('video_share_links').insert({
        code, join_url: joinUrl, expires_at: new Date(tokenExp * 1000).toISOString(),
      });
      if (error) throw error;
      const publicBase = (Deno.env.get('VIDEO_SHARE_PUBLIC_BASE_URL') ?? url).replace(/\/+$/, '');
      const shareUrl = `${publicBase}/functions/v1/j?c=${code}`;
      return Response.json({ url: shareUrl }, { headers: cors });
    }
    return Response.json({ url: joinUrl }, { headers: cors });
  } catch {
    return Response.json({ error: 'Unable to open your video session. Please try again.' }, { status: 503, headers: cors });
  }
});
