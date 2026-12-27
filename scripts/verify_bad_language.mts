// Verify that profanity and zero-tolerance terms are blocked in chat and published text. Writes are
// made as the real student and tutor through the public API wherever a user could make
// them, so what is proven is the database's behaviour, not the app's.
//
// Needs: supabase start (0145 applied) + node supabase/seed_demo.mjs
//   pnpm dlx tsx scripts/verify_bad_language.mts
import { DEV_PASSWORD } from './_devPassword.mjs'
import { createClient } from '@supabase/supabase-js'
import { initSupabase, api, auth } from '../packages/core/src/index.ts'

const URL = 'http://127.0.0.1:54321'
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const SERVICE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU'

let pass = 0, fail = 0, n = 0
const step = (ok: boolean, msg: string) => {
  ok ? pass++ : fail++
  console.log(`${++n}) ${ok ? 'PASS ✅' : 'FAIL ❌'} — ${msg}`)
}
const RULES = /community rules/i
const CHAT_REJECTION = 'That wording breaks our community rules. Please revise it and try again.'

const svc = createClient(URL, SERVICE, { auth: { persistSession: false } })
const as = async (email: string) => {
  const c = createClient(URL, ANON, { auth: { persistSession: false } })
  const { data, error } = await c.auth.signInWithPassword({ email, password: DEV_PASSWORD })
  if (error) throw new Error(`sign-in as ${email} failed: ${error.message}`)
  return { c, id: data.user!.id }
}

const student = await as('student@crimson.ua.edu')
const tutor = await as('sara@crimson.ua.edu')
const { error: termsError } = await svc.from('users')
  .update({ terms_accepted_at: new Date().toISOString() }).in('id', [student.id, tutor.id])
if (termsError) throw new Error(`setup Terms acceptance: ${termsError.message}`)
const tag = `badlang_${Date.now()}`
const SWEAR = `this problem set is fucking impossible ${tag}`
const CLEAN = `Can we go over the class assignment on Scunthorpe? ${tag}`
const messageIds: string[] = []
let bioBefore: string | null = null
const startedAt = new Date().toISOString()
const flagsFor = async (messageId: string) =>
  (await svc.from('content_reports').select('*').eq('target_message_id', messageId)).data ?? []

initSupabase({ url: URL, anonKey: ANON })
await auth.signInWithPassword('student@crimson.ua.edu', DEV_PASSWORD)
const { data: convo } = await svc.from('conversations')
  .upsert({ student_id: student.id, tutor_id: tutor.id }, { onConflict: 'student_id,tutor_id' })
  .select('id').single()

try {
  let swearErr = ''
  try { const m = await api.chat.sendMessage(convo!.id, SWEAR); messageIds.push(m.id) } catch (e) { swearErr = (e as Error).message }
  step(swearErr === CHAT_REJECTION, 'the app send path rejects swearing with the community-rules message')
  const { data: saved, error: readError } = await svc.from('messages').select('id')
    .eq('conversation_id', convo!.id).eq('content', SWEAR)
  step(!readError && saved?.length === 0, 'no rejected chat message was persisted')

  const clean = await api.chat.sendMessage(convo!.id, CLEAN)
  messageIds.push(clean.id)
  step((await flagsFor(clean.id)).length === 0, 'an ordinary message is not flagged ("class assignment", "Scunthorpe")')

  let slurErr = ''
  try { const m = await api.chat.sendMessage(convo!.id, 'you are a complete retard'); messageIds.push(m.id) } catch (e) { slurErr = (e as Error).message }
  step(RULES.test(slurErr), `the zero-tolerance list is still BLOCKED in chat: "${slurErr || 'ACCEPTED'}"`)

  // A direct insert, skipping the app, is rejected just the same.
  const direct = await student.c.from('messages')
    .insert({ conversation_id: convo!.id, sender_id: student.id, content: `oh SHIT! ${tag}` }).select('id').single()
  if (direct.data) messageIds.push(direct.data.id)
  step(direct.error?.code === '23514' && direct.error.message === CHAT_REJECTION,
    'a direct client insert rejects case-insensitive profanity at a word boundary')

  const reply = await tutor.c.from('messages')
    .insert({ conversation_id: convo!.id, sender_id: tutor.id, content: `no shit ${tag}` }).select('id').single()
  if (reply.data) messageIds.push(reply.data.id)
  step(reply.error?.code === '23514' && reply.error.message === CHAT_REJECTION,
    'profanity is rejected for the tutor as well')
  const accepted: string[] = []
  for (const w of ['fuckers', 'motherfucking', 'shithead', 'Bitchy', 'CUNTS', 'pussies']) {
    const r = await student.c.from('users').update({ major: `${w} studies` }).eq('id', student.id)
    if (!RULES.test(r.error?.message ?? '')) accepted.push(w)
  }
  step(accepted.length === 0, `plurals and other forms of listed words are BLOCKED in a major${accepted.length ? ` — ACCEPTED: ${accepted.join(', ')}` : ''}`)

  const edited = await svc.from('messages').update({ content: `still bullshit ${tag}` }).eq('id', clean.id)
  const { data: unchanged } = await svc.from('messages').select('content').eq('id', clean.id).single()
  step(edited.error?.code === '23514' && edited.error.message === CHAT_REJECTION && unchanged?.content === CLEAN,
    'updating an existing message to include profanity is rejected without changing its text')

  // ---- what a user can and cannot do with flags ----
  const seen = await student.c.from('content_reports').select('id').in('target_message_id', messageIds)
  step(!seen.error && (seen.data ?? []).length === 0, 'no moderation report is visible to the sender')
  const seenByOther = await tutor.c.from('content_reports').select('id').in('target_message_id', messageIds)
  step(!seenByOther.error && (seenByOther.data ?? []).length === 0, 'no moderation report is visible to the other participant')

  const forged = await tutor.c.from('content_reports').insert({
    reporter_id: null, auto_flagged: true, target_kind: 'message', target_message_id: clean.id, reason: 'inappropriate',
  })
  step(/row-level security/i.test(forged.error?.message ?? ''), `a user cannot forge an automatic flag: "${forged.error?.message ?? 'ACCEPTED'}"`)
  const halfForged = await tutor.c.from('content_reports').insert({
    reporter_id: tutor.id, auto_flagged: true, target_kind: 'message', target_message_id: clean.id, reason: 'inappropriate',
  })
  step(/content_reports_reporter_or_auto/.test(halfForged.error?.message ?? ''), `nor mark their own report as automatic: "${halfForged.error?.message ?? 'ACCEPTED'}"`)
  const real = await tutor.c.from('content_reports').insert({
    reporter_id: tutor.id, target_kind: 'message', target_message_id: clean.id, reason: 'harassment',
  })
  step(real.error === null, `an ordinary report by a person still works${real.error ? `: ${real.error.message}` : ''}`)

  const signedOut = createClient(URL, ANON, { auth: { persistSession: false } })
  for (const fn of ['contains_blocked_term', 'contains_profanity', 'contains_zero_tolerance_term']) {
    for (const [who, c] of [['a signed-in user', student.c], ['a signed-out caller', signedOut]] as const) {
      const r = await c.rpc(fn, { p_text: 'shit retard' })
      step(/permission denied/i.test(r.error?.message ?? '') && r.data == null,
        `${who} cannot call ${fn}() to probe the list: "${r.error?.message ?? `returned ${JSON.stringify(r.data)}`}"`)
    }
  }
  const lastName = await student.c.from('users').update({ last_name: 'Shithead' }).eq('id', student.id)
  step(RULES.test(lastName.error?.message ?? ''), 'writes still reach the filter with the list locked away (a last name is BLOCKED)')

  // ---- the admin queue ----
  await auth.signOut()
  await auth.signInWithPassword('admin@crimson.ua.edu', DEV_PASSWORD)
  const queue = await api.admin.listReports()
  const mine = queue.find((r) => !r.autoFlagged && r.targetMessageId === clean.id)
  step(!!mine && mine.reporterId === tutor.id && mine.messageContent === CLEAN && !!mine.messageSenderName,
    'an admin sees the ordinary report in the queue, with the message and who sent it')
  if (mine) {
    await api.admin.resolveReport(mine.id, 'dismissed')
    const after = (await flagsFor(clean.id)).find((f) => f.id === mine.id)
    step(after?.status === 'dismissed', 'an admin can dismiss the report')
  } else step(false, 'an admin can dismiss the report (no report to dismiss)')

  const { data: room } = await svc.from('conversations').select('id').eq('kind', 'admin').single()
  let adminErr = ''
  try { const m = await api.chat.sendMessage(room!.id, `what a shitty report ${tag}`); messageIds.push(m.id) } catch (e) { adminErr = (e as Error).message }
  step(adminErr === CHAT_REJECTION, 'the admin team room rejects profanity too')

  // ---- published text: blocked ----
  bioBefore = (await svc.from('tutor_profiles').select('bio').eq('user_id', tutor.id).single()).data!.bio
  const before = bioBefore
  const bio = await tutor.c.from('tutor_profiles').update({ bio: 'I make accounting less shitty.' }).eq('user_id', tutor.id)
  const bioNow = (await svc.from('tutor_profiles').select('bio').eq('user_id', tutor.id).single()).data!.bio
  step(RULES.test(bio.error?.message ?? '') && bioNow === before, `a tutor bio with swearing is BLOCKED: "${bio.error?.message ?? 'ACCEPTED'}"`)
  const okBio = await tutor.c.from('tutor_profiles').update({ bio: 'I assess each class assignment with you. Cockburn Hall tutor.' }).eq('user_id', tutor.id)
  step(okBio.error === null, `an innocent bio still saves ("assess", "class", "Cockburn")${okBio.error ? `: ${okBio.error.message}` : ''}`)

  const name = await student.c.from('users').update({ first_name: 'Bitch' }).eq('id', student.id)
  const major = await student.c.from('users').update({ major: 'Bullshit Studies' }).eq('id', student.id)
  step(RULES.test(name.error?.message ?? '') && RULES.test(major.error?.message ?? ''),
    `a name and a major with swearing are BLOCKED: ${[name, major].map((r) => (r.error ? 'blocked' : 'ACCEPTED')).join('/')}`)

  const { data: booking, error: bErr } = await svc.from('bookings').insert({
    student_id: student.id, tutor_id: tutor.id, subject: 'MGT 300',
    scheduled_at: new Date(Date.now() - 7 * 864e5).toISOString(), duration_minutes: 60,
    price: 25, platform_fee: 4.38, tutor_payout_amount: 20.62, session_type: 'in_person',
    status: 'completed', refund_status: 'not_applicable', stripe_payment_intent_id: `sim_pi_${tag}`,
    cancellation_deadline: new Date(Date.now() - 8 * 864e5).toISOString(),
  }).select('id').single()
  if (bErr) throw new Error(`could not create the review's booking: ${bErr.message}`)
  const review = await svc.from('reviews').insert({
    booking_id: booking!.id, reviewer_id: student.id, subject_user_id: tutor.id, rating: 1, comment: 'what a fucking waste',
  })
  step(RULES.test(review.error?.message ?? ''), `a review comment with swearing is BLOCKED: "${review.error?.message ?? 'ACCEPTED'}"`)
  const okReview = await svc.from('reviews').insert({
    booking_id: booking!.id, reviewer_id: student.id, subject_user_id: tutor.id, rating: 5, comment: 'Really clear explanations, thanks!',
  })
  step(okReview.error === null, `an ordinary review still posts${okReview.error ? `: ${okReview.error.message}` : ''}`)
  await svc.from('bookings').delete().eq('id', booking!.id) // cascades the review
} finally {
  if (bioBefore !== null) await svc.from('tutor_profiles').update({ bio: bioBefore }).eq('user_id', tutor.id)
  // Each message and the booking notified the other person; those rows carry the test text.
  await svc.from('notifications').delete().in('user_id', [student.id, tutor.id]).gte('created_at', startedAt)
  await svc.from('content_reports').delete().in('target_message_id', messageIds)
  await svc.from('messages').delete().in('id', messageIds)
  await svc.from('bookings').delete().eq('stripe_payment_intent_id', `sim_pi_${tag}`)
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
