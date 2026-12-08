// Local stack only: a tutor's star average is hidden from students and tutors until the tutor
// has 3 approved reviews; admins always see it (0133).
// pnpm dlx tsx scripts/verify_star_average_min_reviews.mts
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { DEV_PASSWORD } from './_devPassword.mjs';

const URL = 'http://127.0.0.1:54321';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const svc = createClient(URL, SERVICE, { auth: { persistSession: false } });
type Client = ReturnType<typeof createClient>;
let passed = 0;
function check(name: string, ok: boolean, detail = '') {
  assert.ok(ok, `${name}${detail ? ` (${detail})` : ''}`);
  console.log(`✅ ${name}`);
  passed++;
}
async function signIn(email: string) {
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const login = await c.auth.signInWithPassword({ email, password: DEV_PASSWORD });
  if (login.error || !login.data.user) throw login.error ?? new Error(`no user for ${email}`);
  return { c, id: login.data.user.id };
}

const student = await signIn('student@crimson.ua.edu');
const tutor = await signIn('sara@crimson.ua.edu');
const admin = await signIn('admin@crimson.ua.edu');
const before = await svc.from('tutor_profiles').select('rating_avg').eq('user_id', tutor.id).single();
if (before.error) throw before.error;
const existing = await svc.from('reviews').select('id, approval_status').eq('subject_user_id', tutor.id);
if (existing.error) throw existing.error;
const bookingIds: string[] = [];
const reviewIds: string[] = [];

const seenBy = async (c: Client) => {
  const r = await c.from('tutor_public_profiles').select('rating_avg').eq('id', tutor.id).single();
  if (r.error) throw r.error;
  return r.data.rating_avg as number | null;
};
async function addReview(status: 'approved' | 'pending') {
  const booking = await svc.from('bookings').insert({
    student_id: student.id, tutor_id: tutor.id, subject: 'AC 210',
    scheduled_at: new Date(Date.now() - (bookingIds.length + 40) * 86400000).toISOString(),
    duration_minutes: 60, price: 30, tutor_payout_amount: 24, session_type: 'video',
    status: 'completed', cancellation_deadline: new Date().toISOString(),
  }).select('id').single();
  if (booking.error) throw booking.error;
  bookingIds.push(booking.data.id);
  const review = await svc.from('reviews').insert({
    booking_id: booking.data.id, reviewer_id: student.id, subject_user_id: tutor.id,
    rating: 4, comment: 'Star average verification', approval_status: status,
  }).select('id').single();
  if (review.error) throw review.error;
  reviewIds.push(review.data.id);
}

try {
  // Start from a tutor with no approved reviews and a stored average that differs from the
  // reviews (2 vs 4): students and tutors must get the live average, never the stored column.
  await svc.from('reviews').update({ approval_status: 'pending' }).eq('subject_user_id', tutor.id);
  const set = await svc.from('tutor_profiles').update({ rating_avg: 2 }).eq('user_id', tutor.id);
  if (set.error) throw set.error;

  await addReview('approved');
  check('1 approved review: a student does not get the average', (await seenBy(student.c)) === null);
  check('1 approved review: the tutor does not get their own average', (await seenBy(tutor.c)) === null);
  check('1 approved review: an admin still gets the average', Number(await seenBy(admin.c)) === 2);

  await addReview('approved');
  await addReview('pending');
  check('2 approved + 1 pending: still hidden from a student', (await seenBy(student.c)) === null);
  check('2 approved + 1 pending: still hidden from the tutor', (await seenBy(tutor.c)) === null);

  await addReview('approved');
  check('3 approved reviews: a student gets the average of those reviews, not the stale stored one', Number(await seenBy(student.c)) === 4);
  check('3 approved reviews: the tutor gets their own average', Number(await seenBy(tutor.c)) === 4);

  const anon = await createClient(URL, ANON, { auth: { persistSession: false } })
    .from('tutor_public_profiles').select('rating_avg').eq('id', tutor.id);
  check('signed-out callers get nothing from the view', !!anon.error || (anon.data ?? []).length === 0);
  console.log(`\n${passed} passed, 0 failed`);
} finally {
  if (reviewIds.length) await svc.from('reviews').delete().in('id', reviewIds);
  if (bookingIds.length) await svc.from('bookings').delete().in('id', bookingIds);
  for (const r of existing.data ?? []) {
    await svc.from('reviews').update({ approval_status: r.approval_status }).eq('id', r.id);
  }
  await svc.from('tutor_profiles').update({ rating_avg: before.data.rating_avg }).eq('user_id', tutor.id);
}
