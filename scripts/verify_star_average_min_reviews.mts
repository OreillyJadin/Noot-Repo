// Local stack only: a tutor's star average is visible only to admins.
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

// `author` writes every review; even the author cannot read the review rows.
const author = await signIn('student@crimson.ua.edu');
const tutor = await signIn('sara@crimson.ua.edu');
const otherTutor = await signIn('maya@crimson.ua.edu');
const admin = await signIn('admin@crimson.ua.edu');
const otherEmail = `star-avg-${Date.now()}@crimson.ua.edu`;
const created = await svc.auth.admin.createUser({ email: otherEmail, password: DEV_PASSWORD, email_confirm: true });
if (created.error || !created.data.user) throw created.error ?? new Error('could not create the unrelated student');
const otherStudent = await signIn(otherEmail);

const existing = await svc.from('reviews').select('id, approval_status').eq('subject_user_id', tutor.id);
if (existing.error) throw existing.error;
const bookingIds: string[] = [];
const reviewIds: string[] = [];

const seenBy = async (c: Client) => {
  const r = await c.from('tutor_public_profiles').select('rating_avg').eq('id', tutor.id).single();
  if (r.error) throw r.error;
  return r.data.rating_avg === null ? null : Number(r.data.rating_avg);
};
// What the tutor gets from their own tutor_profiles row, the path the view does not cover.
const storedSeenByTutor = async () => {
  const r = await tutor.c.from('tutor_profiles').select('rating_avg').eq('user_id', tutor.id).single();
  if (r.error) throw r.error;
  return r.data.rating_avg;
};
const hiddenFromEveryone = async (label: string) => {
  check(`${label}: hidden from the review author`, (await seenBy(author.c)) === null);
  check(`${label}: hidden from an unrelated student`, (await seenBy(otherStudent.c)) === null);
  check(`${label}: hidden from an unrelated tutor`, (await seenBy(otherTutor.c)) === null);
  check(`${label}: hidden from the rated tutor in the view`, (await seenBy(tutor.c)) === null);
  check(`${label}: the rated tutor's own tutor_profiles row has no average`, (await storedSeenByTutor()) === null);
};
async function addReview(status: 'approved' | 'pending', rating: number) {
  const booking = await svc.from('bookings').insert({
    student_id: author.id, tutor_id: tutor.id, subject: 'AC 210',
    scheduled_at: new Date(Date.now() - (bookingIds.length + 40) * 86400000).toISOString(),
    duration_minutes: 60, price: 30, tutor_payout_amount: 24, session_type: 'video',
    status: 'completed', cancellation_deadline: new Date().toISOString(),
  }).select('id').single();
  if (booking.error) throw booking.error;
  bookingIds.push(booking.data.id);
  const review = await svc.from('reviews').insert({
    booking_id: booking.data.id, reviewer_id: author.id, subject_user_id: tutor.id,
    rating, comment: 'Star average verification', approval_status: status,
  }).select('id').single();
  if (review.error) throw review.error;
  reviewIds.push(review.data.id);
  return review.data.id as string;
}

try {
  // Start from a tutor with no approved reviews.
  await svc.from('reviews').update({ approval_status: 'pending' }).eq('subject_user_id', tutor.id);

  // The stored column is retired: even the server cannot leave a value in it, so there is
  // nothing for the tutor to read or to guess at through an update.
  const write = await svc.from('tutor_profiles').update({ rating_avg: 5 }).eq('user_id', tutor.id).select('rating_avg').single();
  check('a server write to tutor_profiles.rating_avg leaves it empty', !write.error && write.data?.rating_avg === null,
    JSON.stringify(write.data ?? write.error?.message));
  const guess = await tutor.c.from('tutor_profiles').update({ rating_avg: 5 }).eq('user_id', tutor.id);
  check('the tutor cannot set tutor_profiles.rating_avg', /only be set by the server/.test(guess.error?.message ?? ''),
    guess.error?.message ?? 'no error');

  await addReview('approved', 5);
  await hiddenFromEveryone('1 approved review');
  check('1 approved review: an admin gets the average', (await seenBy(admin.c)) === 5);

  await addReview('approved', 3);
  await addReview('pending', 1);
  await hiddenFromEveryone('2 approved + 1 pending');
  check('2 approved + 1 pending: an admin gets the average of the approved two', (await seenBy(admin.c)) === 4);

  const third = await addReview('approved', 4);
  await hiddenFromEveryone('3 approved reviews');
  check('3 approved reviews: an admin gets the average', (await seenBy(admin.c)) === 4);
  for (const [who, c] of [['the review author', author.c], ['an unrelated student', otherStudent.c],
    ['an unrelated tutor', otherTutor.c], ['the rated tutor', tutor.c]] as const) {
    const read = await c.from('reviews').select('id, rating, comment').in('id', reviewIds);
    check(`review rows: ${who} cannot read them`, !read.error && read.data.length === 0);
  }
  const adminReviews = await admin.c.from('reviews').select('id, rating, comment').in('id', reviewIds);
  check('review rows: an admin can read ratings and comments, including pending ones',
    !adminReviews.error && adminReviews.data.length === reviewIds.length &&
    adminReviews.data.some((r) => r.rating === 1 && r.comment === 'Star average verification'));

  const reject = await svc.from('reviews').update({ approval_status: 'rejected' }).eq('id', third);
  if (reject.error) throw reject.error;
  await hiddenFromEveryone('one of the 3 rejected');
  check('one of the 3 rejected: an admin gets the average of the remaining two', (await seenBy(admin.c)) === 4);

  // The pre-0133 averages are kept in an admin-only backup table.
  const BACKUP = 'tutor_rating_avg_backup_0133';
  const seeded = await svc.from(BACKUP).upsert({ user_id: tutor.id, rating_avg: 4.5 });
  if (seeded.error) throw seeded.error;
  for (const [who, c] of [['the rated tutor', tutor.c], ['the review author', author.c],
    ['an unrelated student', otherStudent.c], ['an unrelated tutor', otherTutor.c]] as const) {
    const read = await c.from(BACKUP).select('rating_avg');
    check(`backup table: ${who} reads nothing`, !!read.error || (read.data ?? []).length === 0);
    const wrote = await c.from(BACKUP).upsert({ user_id: tutor.id, rating_avg: 1 });
    check(`backup table: ${who} cannot write`, !!wrote.error, 'no error');
  }
  const signedOut = await createClient(URL, ANON, { auth: { persistSession: false } }).from(BACKUP).select('rating_avg');
  check('backup table: signed-out callers read nothing', !!signedOut.error || (signedOut.data ?? []).length === 0);
  const adminRead = await admin.c.from(BACKUP).select('rating_avg').eq('user_id', tutor.id).maybeSingle();
  check('backup table: an admin reads the saved average', Number(adminRead.data?.rating_avg) === 4.5,
    JSON.stringify(adminRead.data ?? adminRead.error?.message));
  check('backup table: an admin cannot change it', !!(await admin.c.from(BACKUP).update({ rating_avg: 1 }).eq('user_id', tutor.id)).error);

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
  await svc.from('tutor_rating_avg_backup_0133').delete().eq('user_id', tutor.id);
  await svc.auth.admin.deleteUser(created.data.user.id);
}
