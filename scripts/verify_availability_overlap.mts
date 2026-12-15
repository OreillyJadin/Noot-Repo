// Local Supabase only; no Edge Functions or demo seed needed.
// pnpm dlx tsx scripts/verify_availability_overlap.mts
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { DEV_PASSWORD } from './_devPassword.mjs';

const URL = 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const service = createClient(URL, SERVICE, { auth: { persistSession: false } });
const tutor = createClient(URL, ANON, { auth: { persistSession: false } });
const userIds: string[] = [];
const failures: string[] = [];

async function createTutor() {
  const email = `availability-overlap-${crypto.randomUUID()}@crimson.ua.edu`;
  const { data, error } = await service.auth.admin.createUser({
    email, password: DEV_PASSWORD, email_confirm: true,
  });
  if (error) throw error;
  const id = data.user.id;
  userIds.push(id);
  const { error: roleError } = await service.from('user_roles').insert({ user_id: id, role: 'tutor' });
  if (roleError) throw roleError;
  return { id, email };
}

function expectCode(name: string, error: { code: string } | null, code: string) {
  if (error?.code === code) console.log(`✅ ${name} (${code})`);
  else failures.push(`${name}: expected ${code}, got ${error?.code ?? 'a successful write'}`);
}

const window = (tutor_id: string, day_of_week: number, start_time: string, end_time: string) =>
  ({ tutor_id, day_of_week, start_time, end_time });

try {
  const { id, email } = await createTutor();
  const { id: otherId } = await createTutor();
  const { error: signInError } = await tutor.auth.signInWithPassword({ email, password: DEV_PASSWORD });
  if (signInError) throw signInError;

  const { error: seedError } = await tutor.from('tutor_availability').insert(window(id, 1, '09:00', '11:00'));
  if (seedError) throw seedError;

  const { error: allowedError } = await service.from('tutor_availability').insert([
    window(id, 1, '13:00', '14:00'),
    window(id, 2, '09:00', '11:00'),
    window(otherId, 1, '09:00', '11:00'),
  ]);
  if (allowedError) throw allowedError;
  const { error: adjacentError } = await tutor.from('tutor_availability').insert(window(id, 1, '11:00', '12:00'));
  if (adjacentError) throw adjacentError;
  console.log('✅ adjacent windows, different weekdays and different tutors are allowed');

  const { error: tutorOverlap } = await tutor.from('tutor_availability').insert(window(id, 1, '10:00', '11:30'));
  expectCode('plain tutor cannot insert a partial overlap', tutorOverlap, '23P01');
  const { error: serviceOverlap } = await service.from('tutor_availability').insert(window(id, 1, '09:30', '10:00'));
  expectCode('service role cannot insert a contained overlap', serviceOverlap, '23P01');
  const { error: updateOverlap } = await tutor.from('tutor_availability').update({ start_time: '10:30' })
    .eq('tutor_id', id).eq('day_of_week', 1).eq('start_time', '13:00');
  expectCode('plain tutor cannot update a window to overlap', updateOverlap, '23P01');
  const { error: otherTutorWrite } = await tutor.from('tutor_availability').insert(window(otherId, 1, '13:00', '14:00'));
  expectCode('RLS still blocks writes for another tutor', otherTutorWrite, '42501');
} finally {
  for (const id of userIds) {
    const { error } = await service.auth.admin.deleteUser(id);
    if (error) failures.push(`cleanup user: ${error.message}`);
  }
}

assert.deepEqual(failures, []);
