// Run against a migrated local stack: pnpm dlx tsx scripts/verify_chat_clear.mts
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { api, initSupabase } from '../packages/core/src/index.ts';
import { DEV_PASSWORD } from './_devPassword.mjs';

const url = 'http://127.0.0.1:54321';
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!anonKey || !serviceKey) throw new Error('Set local SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY');
const service = createClient(url, serviceKey, { auth: { persistSession: false } });
const client = initSupabase({ url, anonKey });
const users: string[] = [];
let conversationId: string | undefined;
let checks = 0;

function ok(error: unknown) { if (error) throw error; }
function pass(message: string) { checks++; console.log(`PASS ${message}`); }

async function makeUser(label: string) {
  const email = `clear-${label}-${crypto.randomUUID()}@crimson.ua.edu`;
  const { data, error } = await service.auth.admin.createUser({
    email, password: DEV_PASSWORD, email_confirm: true,
  });
  ok(error);
  const id = data.user!.id;
  users.push(id);
  ok((await service.from('users').update({
    status: 'active', terms_accepted_at: new Date().toISOString(),
  }).eq('id', id)).error);
  return { id, email };
}

async function signIn(email: string) {
  ok((await client.auth.signInWithPassword({ email, password: DEV_PASSWORD })).error);
}

async function listed() {
  return (await api.chat.listConversations()).find((c) => c.id === conversationId);
}

try {
  const student = await makeUser('student');
  const tutor = await makeUser('tutor');
  const outsider = await makeUser('outsider');
  ok((await service.from('user_roles').upsert({ user_id: tutor.id, role: 'tutor' })).error);
  const direct = await service.from('conversations').insert({
    student_id: student.id, tutor_id: tutor.id, kind: 'direct',
  }).select('id').single();
  ok(direct.error);
  const id = direct.data!.id as string;
  conversationId = id;
  const studentClear = { conversation_id: id, user_id: student.id };

  await signIn(student.email);
  assert.equal((await listed())?.lastMessage, null);
  await api.chat.clearConversation(id);
  assert.equal(await listed(), undefined);
  pass('student can clear an empty conversation');

  await signIn(tutor.email);
  assert.equal((await listed())?.lastMessage, null);
  const privateClear = await client.from('conversation_clears').select('*').match(studentClear);
  ok(privateClear.error);
  assert.deepEqual(privateClear.data, []);
  assert.equal((await client.from('conversation_clears').insert(studentClear)).error?.code, '42501');
  const update = await client.from('conversation_clears').update({
    cleared_at: '2000-01-01T00:00:00Z',
  }).match(studentClear).select('conversation_id');
  ok(update.error);
  assert.deepEqual(update.data, []);
  const remove = await client.from('conversation_clears').delete().match(studentClear).select('conversation_id');
  ok(remove.error);
  assert.deepEqual(remove.data, []);
  pass('a clear is private and the other participant cannot read, write, or delete it');

  const newMessage = await api.chat.sendMessage(id, 'Ready for our session?');
  await signIn(student.email);
  assert.equal((await listed())?.lastMessage?.id, newMessage.id);
  await api.chat.clearConversation(id);
  assert.equal(await listed(), undefined);
  assert.ok((await api.chat.listMessages(id)).some((message) => message.id === newMessage.id));
  pass('a new message restores the chat; clearing again hides the row without deleting messages');

  await signIn(tutor.email);
  assert.equal((await listed())?.lastMessage?.id, newMessage.id);
  await api.chat.clearConversation(id);
  assert.equal(await listed(), undefined);
  pass('the tutor can clear the same chat independently');

  await signIn(outsider.email);
  await assert.rejects(api.chat.clearConversation(id), { code: '42501' });
  pass('a nonparticipant cannot clear a direct conversation');

  const adminRoom = await service.from('conversations').select('id').eq('kind', 'admin').single();
  ok(adminRoom.error);
  ok((await service.from('user_roles').upsert({ user_id: outsider.id, role: 'admin' })).error);
  await assert.rejects(api.chat.clearConversation(adminRoom.data!.id), { code: '42501' });
  pass('an admin cannot clear the admin room');
  console.log(`\n${checks} passed, 0 failed`);
} finally {
  await client.auth.signOut();
  if (conversationId) ok((await service.from('conversations').delete().eq('id', conversationId)).error);
  for (const id of users) {
    ok((await service.from('users').delete().eq('id', id)).error);
    ok((await service.auth.admin.deleteUser(id)).error);
  }
}
