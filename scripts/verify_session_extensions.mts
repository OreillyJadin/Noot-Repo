import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { DEV_PASSWORD } from './_devPassword.mjs';
import { authorizeHold, cancelHold, createManualCaptureIntent, getPaymentIntent, stripeTestMode } from './_stripe_test.mts';

const url = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Local Supabase only');
if (process.env.STRIPE_SECRET_KEY && !stripeTestMode()) throw new Error('Extension verification requires a Stripe test key');
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!anonKey || !serviceKey) throw new Error('Set local SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY');
const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
const users: string[] = [];
const bookings: string[] = [];
const holds: string[] = [];
const start = Date.now() - 20 * 60_000;
const originalEnd = start + 30 * 60_000;

function checked<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data;
}

async function makeUser(label: string) {
  const email = `extension-${label}-${crypto.randomUUID()}@crimson.ua.edu`;
  const { user } = checked(await admin.auth.admin.createUser({ email, password: DEV_PASSWORD, email_confirm: true }));
  assert.ok(user);
  users.push(user.id);
  const client = createClient(url, anonKey!, { auth: { persistSession: false } });
  checked(await client.auth.signInWithPassword({ email, password: DEV_PASSWORD }));
  return { id: user.id, client };
}

async function makeBooking(student: string, tutor: string, startAt: number, paymentId: string | null) {
  const isFree = paymentId === null;
  const booking = checked(await admin.from('bookings').insert({
    student_id: student, tutor_id: tutor, subject: 'MGT 300', status: 'confirmed', session_type: 'in_person',
    scheduled_at: new Date(startAt).toISOString(), cancellation_deadline: new Date(startAt).toISOString(),
    duration_minutes: 30, price: isFree ? 0 : 10, student_fee: isFree ? 0 : 1.70,
    platform_fee: isFree ? 0 : 3.25, tutor_payout_amount: isFree ? 0 : 6.75,
    stripe_payment_intent_id: paymentId,
  }).select('id').single());
  bookings.push(booking.id);
  return booking.id as string;
}

const action = (actor: string, booking: string, kind: string, extension?: string, minutes?: number) =>
  admin.rpc('session_extension_action', {
    p_actor: actor, p_booking: booking, p_action: kind, p_extension: extension, p_minutes: minutes,
  });

try {
  const student = await makeUser('student');
  const tutor = await makeUser('tutor');
  const outsider = await makeUser('outsider');
  const base = await makeBooking(student.id, tutor.id, start, `pi_fixture_${crypto.randomUUID()}`);
  assert.ok((await student.client.from('session_extensions').insert({
    booking_id: base, minutes: 30, amount_cents: 50, payout_cents: 50, original_end: new Date(originalEnd).toISOString(),
  })).error);
  assert.ok((await student.client.rpc('session_extension_action', {
    p_actor: student.id, p_booking: base, p_action: 'start', p_minutes: 30,
  })).error);
  assert.equal((await action(outsider.id, base, 'options')).error?.code, 'P0002');
  assert.equal((await action(tutor.id, base, 'start', undefined, 30)).error?.code, '42501');
  console.log('PASS client writes, forged actors, and nonparticipant reads are blocked');

  // 30 and 60 min options are available even without tutor_availability rows.
  assert.deepEqual(checked(await action(student.id, base, 'options')).options, [
    { minutes: 30, amountCents: 1170 },
    { minutes: 60, amountCents: 2340 },
  ]);
  const { id } = checked(await action(student.id, base, 'start', undefined, 30));
  assert.ok((await student.client.from('session_extensions').select('stripe_payment_intent_id').eq('booking_id', base)).error);
  assert.ok((await student.client.from('session_extensions').update({ status: 'approved' }).eq('booking_id', base)).error);
  assert.equal(checked(await action(student.id, base, 'start', undefined, 30)).id, id);
  assert.equal(checked(await action(student.id, base, 'options')).request.amountCents, 1170);
  assert.ok((await action(student.id, base, 'submit', id)).error);
  checked(await admin.from('session_extensions').update({ stripe_payment_intent_id: `pi_fixture_${id}` }).eq('id', id));
  checked(await action(student.id, base, 'submit', id));
  assert.ok((await action(student.id, base, 'approve', id)).error);
  console.log('PASS 30/60 min extensions quote at the original rate without requiring extra availability and only the tutor may approve');

  const conflict = await makeBooking(outsider.id, tutor.id, originalEnd, `pi_fixture_${crypto.randomUUID()}`);
  assert.ok((await action(tutor.id, base, 'approve', id)).error);
  checked(await admin.from('bookings').delete().eq('id', conflict));
  checked(await action(tutor.id, base, 'approve', id));
  checked(await action(tutor.id, base, 'approve', id));
  const after = checked(await admin.from('bookings').select('scheduled_end,duration_minutes,price')
    .eq('id', base).single());
  assert.equal(after.duration_minutes, 60);
  const own = checked(await student.client.from('bookings').select('duration_minutes,session_extensions(minutes)')
    .eq('id', base).single());
  assert.deepEqual(own.session_extensions, [{ minutes: 30 }]);
  assert.equal(own.duration_minutes - own.session_extensions[0].minutes, 30);
  assert.deepEqual(checked(await outsider.client.from('session_extensions').select('minutes').eq('booking_id', base)), []);
  assert.equal(Date.parse(after.scheduled_end), originalEnd + 30 * 60_000);
  assert.equal(Number(after.price), 10);
  assert.equal(checked(await admin.rpc('expire_session_extension', { p_extension: id })), false);
  console.log('PASS late conflicts block approval; retry does not extend or charge twice');

  // Free/admin bookings ($0, no Stripe PI) can also be extended.
  checked(await admin.from('bookings').update({ status: 'cancelled' }).eq('id', base));
  const freeBooking = await makeBooking(student.id, tutor.id, start, null);
  assert.deepEqual(checked(await action(student.id, freeBooking, 'options')).options, [
    { minutes: 30, amountCents: 0 },
    { minutes: 60, amountCents: 0 },
  ]);
  const freeStart = checked(await action(student.id, freeBooking, 'start', undefined, 60));
  checked(await action(student.id, freeBooking, 'submit', freeStart.id));
  checked(await action(tutor.id, freeBooking, 'approve', freeStart.id));
  const freeAfter = checked(await admin.from('bookings').select('duration_minutes').eq('id', freeBooking).single());
  assert.equal(freeAfter.duration_minutes, 90);
  console.log('PASS free/admin bookings can be extended for 30 or 60 min without Stripe');

  if (stripeTestMode()) {
    checked(await admin.from('bookings').update({ status: 'cancelled' }).eq('id', freeBooking));
    const original = await createManualCaptureIntent(1170);
    holds.push(original.id);
    const paid = await makeBooking(student.id, tutor.id, start, original.id);
    const hold = checked(await student.client.functions.invoke('session-extension', {
      body: { action: 'start', bookingId: paid, minutes: 30 },
    }));
    const extension = checked(await admin.from('session_extensions').select('stripe_payment_intent_id')
      .eq('id', hold.id).single());
    holds.push(extension.stripe_payment_intent_id);
    const authorized = await authorizeHold(extension.stripe_payment_intent_id);
    assert.equal(authorized.livemode, false);
    assert.equal(authorized.status, 'requires_capture');
    checked(await student.client.functions.invoke('session-extension', {
      body: { action: 'submit', bookingId: paid, extensionId: hold.id },
    }));
    checked(await tutor.client.functions.invoke('session-extension', {
      body: { action: 'deny', bookingId: paid, extensionId: hold.id },
    }));
    assert.equal((await getPaymentIntent(extension.stripe_payment_intent_id)).status, 'canceled');
    assert.equal((await getPaymentIntent(original.id)).status, 'requires_capture');
    console.log('PASS Stripe test-mode denial releases only the separate authorization');
  } else {
    console.log('SKIP Stripe authorization: no test key supplied');
  }
} finally {
  for (const hold of holds) await cancelHold(hold);
  if (bookings.length) {
    checked(await admin.from('session_extensions').delete().in('booking_id', bookings));
    checked(await admin.from('bookings').delete().in('id', bookings));
  }
  for (const id of users) await admin.auth.admin.deleteUser(id);
}
