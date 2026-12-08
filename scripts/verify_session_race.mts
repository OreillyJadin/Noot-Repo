// A session ends exactly one way (QA AMB-02). After PR #209, complete-session and
// report-no-show open 24-hour claims instead of immediately settling money; final
// settlement runs via auto-complete-sessions, cancel-booking, contest-session-claim,
// or resolve-dispute. An exclusive settlement lock ensures concurrent final settlements
// cannot both succeed or move money.
// Against the LOCAL stack with `supabase functions serve` running; simulated payments.
//   pnpm dlx tsx scripts/verify_session_race.mts
import { createClient } from '@supabase/supabase-js';
import { DEV_PASSWORD } from './_devPassword.mjs';

const URL = 'http://127.0.0.1:54321';
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const PASSWORD = DEV_PASSWORD;
const svc = createClient(URL, SERVICE, { auth: { persistSession: false } });

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
  ok ? pass++ : fail++;
}

const created: string[] = [];
async function newUser(tag: string): Promise<{ uid: string; token: string; client: ReturnType<typeof createClient> }> {
  const email = `race-${tag.toLowerCase()}-${Date.now()}${Math.floor(Math.random() * 1e4)}@crimson.ua.edu`;
  const { data: u, error } = await svc.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  created.push(u.user!.id);
  const client = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data: s, error: sErr } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (sErr) throw sErr;
  return { uid: u.user!.id, token: s.session!.access_token, client };
}
async function signIn(email: string): Promise<{ uid: string; token: string }> {
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data: s, error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
  if (error || !s.session) throw error ?? new Error(`Could not sign in as ${email}`);
  return { uid: s.user.id, token: s.session.access_token };
}
async function call(name: string, token: string, body: unknown) {
  const r = await fetch(`${URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = { raw: text };
  }
  return { status: r.status, body: json };
}

const student = await newUser('Student');
const tutor = await newUser('Tutor');
const admin = await signIn('admin@crimson.ua.edu');
let slot = 0;

/** A confirmed, already-finished session paid partly with $5 of Noot credit. */
async function finishedSession(overrides: Record<string, unknown> = {}): Promise<string> {
  const hoursAgo = (overrides.hoursAgo as number | undefined) ?? (3 + slot++ * 1.5);
  const { hoursAgo: _ignore, ...extra } = overrides;
  const scheduledAt = new Date(Date.now() - hoursAgo * 3600e3).toISOString();
  const { data, error } = await svc.from('bookings').insert({
    student_id: student.uid, tutor_id: tutor.uid, subject: 'MGT 300', scheduled_at: scheduledAt,
    duration_minutes: 60, price: 28, platform_fee: 4.9, tutor_payout_amount: 23.1, credit_applied: 5,
    status: 'confirmed', session_type: 'in_person', stripe_payment_intent_id: `sim_pi_race_${crypto.randomUUID()}`,
    cancellation_deadline: new Date(Date.parse(scheduledAt) - 864e5).toISOString(),
    ...extra,
  }).select('id').single();
  if (error) throw error;
  return data.id as string;
}

const row = async (id: string) =>
  (await svc.from('bookings')
    .select('status, dispute_status, no_show_party, completion_claimed_at, no_show_claimed_at, refund_status, cancelled_from_status, settlement_locked_at, settlement_lock_id')
    .eq('id', id).single()).data!;

try {
  if ((await fetch(`${URL}/functions/v1/complete-session`, { method: 'OPTIONS' }).catch(() => null))?.ok !== true) {
    throw new Error('Edge Functions are not being served (supabase functions serve)');
  }

  console.log('— complete-session claim vs cancel-booking —');
  let both = 0;
  let mixed = 0;
  for (let i = 0; i < 8; i++) {
    const id = await finishedSession();
    const [done, cancelled] = await Promise.all([
      call('complete-session', tutor.token, { bookingId: id }),
      call('cancel-booking', tutor.token, { bookingId: id }),
    ]);
    const b = await row(id);
    if (done.status === 200 && cancelled.status === 200) both++;
    if (b.completion_claimed_at != null && b.cancelled_from_status != null) mixed++;
    if (b.status === 'cancelled' && b.completion_claimed_at != null) mixed++;
  }
  check('never both completion-claimed and cancelled', both === 0, `${both} of 8 races both succeeded`);
  check('a claimed or cancelled session never mixes claim and cancellation state', mixed === 0, `${mixed} of 8`);

  console.log('— complete-session claim vs report-no-show claim —');
  let settledEarly = 0;
  for (let i = 0; i < 6; i++) {
    const id = await finishedSession();
    await Promise.all([
      call('complete-session', tutor.token, { bookingId: id }),
      call('report-no-show', student.token, { bookingId: id, party: 'tutor' }),
    ]);
    const b = await row(id);
    if (b.status !== 'confirmed' || b.no_show_party != null) settledEarly++;
  }
  check('claim endpoints never settle money directly', settledEarly === 0, `${settledEarly} of 6 left confirmed`);

  console.log('— concurrent final settlement: auto-complete-sessions vs cancel-booking —');
  both = 0;
  mixed = 0;
  let leakedLocks = 0;
  for (let i = 0; i < 6; i++) {
    const id = await finishedSession({ hoursAgo: 50 + i * 2 });
    const [autoRes, cancelRes] = await Promise.all([
      call('auto-complete-sessions', SERVICE, {}),
      call('cancel-booking', tutor.token, { bookingId: id }),
    ]);
    const b = await row(id);
    const autoCompleted = autoRes.status === 200 && Number(autoRes.body.completed ?? 0) > 0;
    if (autoCompleted && cancelRes.status === 200) both++;
    if (b.status !== 'completed' && b.status !== 'cancelled') mixed++;
    if (b.status === 'completed' && b.cancelled_from_status != null) mixed++;
    if (b.settlement_lock_id != null || b.settlement_locked_at != null) leakedLocks++;
  }
  check('auto-complete-sessions and cancel-booking never both succeed', both === 0, `${both} of 6 races both settled`);
  check('auto-complete vs cancel leaves one clean terminal state', mixed === 0, `${mixed} of 6`);
  check('settlement lock is cleared after auto-complete vs cancel', leakedLocks === 0, `${leakedLocks} of 6 leaked`);

  console.log('— concurrent final settlement: resolve-dispute completed vs tutor_no_show —');
  both = 0;
  let mismatched = 0;
  leakedLocks = 0;
  for (let i = 0; i < 6; i++) {
    const id = await finishedSession({ dispute_status: 'flagged', dispute_reason: 'AMB-02 race test' });
    const [completeRes, noShowRes] = await Promise.all([
      call('resolve-dispute', admin.token, { bookingId: id, action: 'resolve', outcome: 'completed' }),
      call('resolve-dispute', admin.token, { bookingId: id, action: 'resolve', outcome: 'tutor_no_show' }),
    ]);
    const b = await row(id);
    if (completeRes.status === 200 && noShowRes.status === 200) both++;
    const expectedStatus = completeRes.status === 200 ? 'completed' : noShowRes.status === 200 ? 'no_show' : null;
    if (!expectedStatus || b.status !== expectedStatus || b.dispute_status !== 'resolved') mismatched++;
    if (b.settlement_lock_id != null || b.settlement_locked_at != null) leakedLocks++;
  }
  check('concurrent resolve-dispute outcomes never both succeed', both === 0, `${both} of 6 races both succeeded`);
  check('winning resolve-dispute outcome matches final booking status', mismatched === 0, `${mismatched} of 6`);
  check('settlement lock is cleared after resolve-dispute', leakedLocks === 0, `${leakedLocks} of 6 leaked`);

  console.log('— sequential calls still work (claims semantics) —');
  const a = await finishedSession();
  const claimRes = await call('complete-session', tutor.token, { bookingId: a });
  const aRow = await row(a);
  check(
    'complete-session opens a pending completion claim',
    claimRes.status === 200 && claimRes.body.status === 'completion_pending' && aRow.status === 'confirmed' && aRow.completion_claimed_at != null,
  );
  const cancelAfterClaim = await call('cancel-booking', tutor.token, { bookingId: a });
  const aRowAfter = await row(a);
  check(
    '…and a later cancel is refused while claim is open',
    cancelAfterClaim.status === 409 && aRowAfter.status === 'confirmed' && aRowAfter.completion_claimed_at != null,
  );
  const c = await finishedSession();
  check('cancel-booking cancels a confirmed session', (await call('cancel-booking', tutor.token, { bookingId: c })).status === 200 && (await row(c)).status === 'cancelled');
  check('…and a later complete is refused', [400, 409].includes((await call('complete-session', tutor.token, { bookingId: c })).status) && (await row(c)).status === 'cancelled');

  console.log('— non-owner RLS check on settlement lock columns —');
  const d = await finishedSession();
  await student.client.from('bookings').update({
    settlement_locked_at: new Date().toISOString(),
    settlement_lock_id: crypto.randomUUID(),
  }).eq('id', d);
  const dRow = await row(d);
  check(
    'student client cannot write settlement lock columns',
    dRow.settlement_locked_at === null && dRow.settlement_lock_id === null,
  );
} finally {
  for (const id of created) await svc.auth.admin.deleteUser(id);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
