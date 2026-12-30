import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/api/index.ts';
import { initSupabase } from '../src/supabase.ts';

test('student stats ignore live and ended-but-unsettled sessions until they are completed', async (t) => {
  const start = Date.parse('2026-12-27T23:00:00Z');
  let now = start - 1;
  const booking = { status: 'confirmed', scheduled_at: new Date(start).toISOString(), duration_minutes: 90 };
  let rows = [booking, { ...booking, status: 'pending' }];
  let fail = false;
  const sb = initSupabase({ url: 'http://127.0.0.1:54321', anonKey: 'local-anon-key' });
  t.mock.method(sb.auth, 'getSession', async () => ({
    data: { session: { user: { id: 'student-id' } } },
    error: null,
  }));
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    assert.equal(url.pathname, '/rest/v1/bookings');
    assert.equal(url.searchParams.get('student_id'), 'eq.student-id');
    assert.equal(url.searchParams.get('status'), 'in.(confirmed,completed)');
    return fail ? Response.json({ message: 'Bookings unavailable' }, { status: 400 }) : Response.json(rows);
  });

  assert.deepEqual(await api.studentStats(), { upcomingCount: 1, sessionsCompleted: 0, hoursLearned: 0 });

  now = start;
  assert.deepEqual(await api.studentStats(), { upcomingCount: 0, sessionsCompleted: 0, hoursLearned: 0 });
  now += 45 * 60_000;
  assert.deepEqual(await api.studentStats(), { upcomingCount: 0, sessionsCompleted: 0, hoursLearned: 0 });
  now += 45 * 60_000;
  assert.deepEqual(await api.studentStats(), { upcomingCount: 0, sessionsCompleted: 0, hoursLearned: 0 });

  booking.status = 'completed';
  assert.deepEqual(await api.studentStats(), { upcomingCount: 0, sessionsCompleted: 1, hoursLearned: 1.5 });

  rows = [];
  assert.deepEqual(await api.studentStats(), { upcomingCount: 0, sessionsCompleted: 0, hoursLearned: 0 });

  fail = true;
  await assert.rejects(api.studentStats(), { message: 'Bookings unavailable' });
});
