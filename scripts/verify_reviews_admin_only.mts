// Local stack only: a review is readable only by admins.
// pnpm dlx tsx scripts/verify_reviews_admin_only.mts
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { DEV_PASSWORD } from './_devPassword.mjs';

const URL = 'http://127.0.0.1:54321';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const svc = createClient(URL, SERVICE, { auth: { persistSession: false } });
const users: string[] = [];
let passed = 0;
function check(name: string, ok: boolean) {
  assert.ok(ok, name);
  console.log(`✅ ${name}`);
  passed++;
}
async function signIn(email: string) {
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const login = await c.auth.signInWithPassword({ email, password: DEV_PASSWORD });
  if (login.error) throw login.error;
  return c;
}
async function user(label: string) {
  const email = `reviewvis${Date.now()}${label}@crimson.ua.edu`;
  const result = await svc.auth.admin.createUser({ email, password: DEV_PASSWORD, email_confirm: true });
  if (result.error) throw result.error;
  users.push(result.data.user!.id);
  return { id: result.data.user!.id, c: await signIn(email) };
}

try {
  const author = await user('author');
  const tutor = await user('tutor');
  const other = await user('other');
  const admin = await signIn('admin@crimson.ua.edu');
  const ids: string[] = [];
  const bookingIds: string[] = [];
  for (const status of ['approved', 'pending'] as const) {
    const booking = await svc.from('bookings').insert({
      student_id: author.id, tutor_id: tutor.id, subject: 'AC 210',
      scheduled_at: new Date(Date.now() - (ids.length + 1) * 86400000).toISOString(),
      duration_minutes: 60, price: 30, tutor_payout_amount: 24, session_type: 'video',
      status: 'completed', cancellation_deadline: new Date().toISOString(),
    }).select('id').single();
    if (booking.error) throw booking.error;
    bookingIds.push(booking.data.id);
    const review = await svc.from('reviews').insert({
      booking_id: booking.data.id, reviewer_id: author.id, subject_user_id: tutor.id,
      rating: 2, comment: 'Review visibility verification', approval_status: status,
    }).select('id').single();
    if (review.error) throw review.error;
    ids.push(review.data.id);
  }
  const seen = async (c: ReturnType<typeof createClient>) => {
    const r = await c.from('reviews').select('id').in('id', ids);
    if (r.error) throw r.error;
    return r.data.length;
  };
  check('another student cannot read an approved or pending review', (await seen(other.c)) === 0);
  check('the tutor a review is about cannot read it', (await seen(tutor.c)) === 0);
  check('anon cannot read reviews', (await seen(createClient(URL, ANON, { auth: { persistSession: false } }))) === 0);
  check('the author cannot read their own reviews', (await seen(author.c)) === 0);
  check('an admin reads every review', (await seen(admin)) === 2);
  const embedded = await other.c.from('users').select('id, reviews!subject_user_id(id)').eq('id', tutor.id);
  check('reviews cannot be read through a join either', !embedded.data?.some((u: any) => u.reviews?.length));
  const ratedByAuthor = await author.c.rpc('my_rated_booking_ids', { p_booking_ids: bookingIds });
  if (ratedByAuthor.error) throw ratedByAuthor.error;
  assert.deepEqual(ratedByAuthor.data.sort(), bookingIds.sort());
  const ratedByTutor = await tutor.c.rpc('my_rated_booking_ids', { p_booking_ids: bookingIds });
  check('the tutor cannot discover whether another user rated the booking', !ratedByTutor.error && ratedByTutor.data.length === 0);
  const signedOut = createClient(URL, ANON, { auth: { persistSession: false } });
  check('anon cannot call the already-rated lookup', !!(await signedOut.rpc('my_rated_booking_ids', { p_booking_ids: bookingIds })).error);
  console.log(`\n${passed} passed, 0 failed`);
} finally {
  for (const id of users) await svc.auth.admin.deleteUser(id);
}
