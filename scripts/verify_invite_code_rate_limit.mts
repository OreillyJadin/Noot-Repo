// Verify AMB-04 against the LOCAL stack: signed-out invite-code and signup-email
// checks cannot bypass their 30-request / 10-minute rate limit by spoofing IP headers,
// while signed-in users keep an independent per-user bucket.
//
// Needs: supabase start && node supabase/seed_demo.mjs
//   pnpm dlx tsx scripts/verify_invite_code_rate_limit.mts
import { DEV_PASSWORD } from './_devPassword.mjs'
import { createClient } from '@supabase/supabase-js'

const URL = 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU'

let pass = 0
let fail = 0
const step = (n: number | string, ok: boolean, msg: string) => {
  if (ok) pass++
  else fail++
  console.log(`${n}) ${ok ? 'PASS ✅' : 'FAIL ❌'} — ${msg}`)
}

const isRateLimited = (error: { message?: string; code?: string } | null) =>
  !!error &&
  error.code === 'P0001' &&
  !!error.message?.includes('Too many invite code checks')

const spoofedHeaders = (n: number): Record<string, string> => ({
  'cf-connecting-ip': `203.0.113.${(n % 250) + 1}`,
  'x-forwarded-for': `198.51.100.${(n % 250) + 1}, 192.0.2.${(n % 250) + 1}`,
  'x-real-ip': `192.0.2.${(n % 250) + 1}`,
  'true-client-ip': `203.0.113.${((n + 100) % 250) + 1}`,
})

const admin = createClient(URL, SERVICE, { auth: { persistSession: false } })
const anon = createClient(URL, ANON, { auth: { persistSession: false } })
const studentClient = createClient(URL, ANON, { auth: { persistSession: false } })

const { data: student, error: studentLookupErr } = await admin
  .from('users')
  .select('id')
  .eq('email', 'student@crimson.ua.edu')
  .single()
if (studentLookupErr || !student) {
  throw new Error('seeded student not found — run node supabase/seed_demo.mjs')
}

const { error: signErr } = await studentClient.auth.signInWithPassword({
  email: 'student@crimson.ua.edu',
  password: DEV_PASSWORD,
})
if (signErr) throw signErr

const clearBuckets = async () => {
  await admin.from('invite_code_checks').delete().neq('id', 0)
}

try {
  await clearBuckets()

  // 1) Signed-out check_invite_code: rotating spoofed IP headers on every call
  //    must still hit the 30-request limit on call 31.
  {
    let succeeded = 0
    let limitErr: { message?: string; code?: string } | null = null
    for (let i = 0; i < 31; i++) {
      const spoofed = createClient(URL, ANON, {
        auth: { persistSession: false },
        global: { headers: spoofedHeaders(i) },
      })
      const { error } = await spoofed.rpc('check_invite_code', { p_code: 'NOOT-ZZZZZZ' })
      if (error) {
        limitErr = error
        break
      }
      succeeded++
    }
    step(
      1,
      succeeded === 30 && isRateLimited(limitErr),
      `signed-out check_invite_code with rotating spoofed headers: ${succeeded} succeeded, next → ${limitErr?.message ?? 'no error'}`,
    )
  }

  // 2) Once exhausted, another signed-out caller with brand-new spoofed headers is still blocked
  //    on both check_invite_code and check_signup_email.
  {
    const freshSpoof = createClient(URL, ANON, {
      auth: { persistSession: false },
      global: { headers: spoofedHeaders(99) },
    })
    const inviteRes = await freshSpoof.rpc('check_invite_code', { p_code: 'NOOT-ZZZZZZ' })
    step(
      '2a',
      isRateLimited(inviteRes.error),
      `fresh spoofed headers still rate-limited on check_invite_code → ${inviteRes.error?.message ?? 'ALLOWED'}`,
    )
    const emailRes = await freshSpoof.rpc('check_signup_email', { p_email: 'student@crimson.ua.edu' })
    step(
      '2b',
      isRateLimited(emailRes.error),
      `fresh spoofed headers still rate-limited on check_signup_email → ${emailRes.error?.message ?? 'ALLOWED'}`,
    )
  }

  // 3) No spoofed IP header value is stored as a client_key bucket.
  {
    const { data: rows, error } = await admin.from('invite_code_checks').select('client_key')
    const keys = [...new Set((rows ?? []).map((r) => r.client_key))]
    step(
      3,
      !error && keys.length === 1 && keys[0] === 'anon',
      `signed-out client_key buckets stored: ${keys.join(', ') || '(none)'}`,
    )
  }

  // 4) Signed-in caller gets an independent bucket (not blocked by anon exhaustion)
  //    and also cannot bypass its own 30-request limit with rotating spoofed headers.
  {
    const { data: sessionData } = await studentClient.auth.getSession()
    const token = sessionData.session?.access_token
    if (!token) throw new Error('missing student access token')

    let succeeded = 0
    let limitErr: { message?: string; code?: string } | null = null
    for (let i = 0; i < 31; i++) {
      const authedSpoof = createClient(URL, ANON, {
        auth: { persistSession: false },
        global: {
          headers: {
            ...spoofedHeaders(i + 50),
            Authorization: `Bearer ${token}`,
          },
        },
      })
      const { error } = await authedSpoof.rpc('check_invite_code', { p_code: 'NOOT-ZZZZZZ' })
      if (error) {
        limitErr = error
        break
      }
      succeeded++
    }
    step(
      4,
      succeeded === 30 && isRateLimited(limitErr),
      `signed-in check_invite_code independent of anon and ignores spoofed headers: ${succeeded} succeeded, next → ${limitErr?.message ?? 'no error'}`,
    )
  }

  // 5) Private rate-limit helper is not callable directly over RPC.
  {
    const anonCall = await anon.rpc('enforce_signup_check_rate_limit' as never)
    const authedCall = await studentClient.rpc('enforce_signup_check_rate_limit' as never)
    const denied = (err: { code?: string } | null) =>
      !!err && (err.code === '42501' || err.code === 'PGRST202')
    step(
      5,
      denied(anonCall.error) && denied(authedCall.error),
      `DENY direct RPC on enforce_signup_check_rate_limit → anon:${anonCall.error?.code ?? 'CALLABLE'}, authed:${authedCall.error?.code ?? 'CALLABLE'}`,
    )
  }
} finally {
  await clearBuckets()
  await studentClient.auth.signOut()
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
