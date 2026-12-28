import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countdownBubbles } from '../lib/countdownLabel.ts';
import { createPendingAcceptances } from '../lib/pendingAcceptances.ts';
import { homeSessionCardState, homeSessionDetailsHref, sessionTabFromParam } from '../lib/sessionTabs.ts';

test('Home countdown has Days, Minutes and Seconds, carrying remaining hours into Minutes', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const start = now + (86_400 + 2 * 3_600 + 3 * 60 + 7) * 1_000;
  assert.deepEqual(countdownBubbles(start, now), [
    { label: 'Days', value: 1 },
    { label: 'Minutes', value: 123 },
    { label: 'Seconds', value: 7 },
  ]);
  assert.deepEqual(countdownBubbles(now + 200, now)?.map(({ value }) => value), [0, 0, 1]);
  assert.equal(countdownBubbles(now, now), null);
  assert.equal(countdownBubbles(now - 1, now), null);
  assert.equal(countdownBubbles(NaN, now), null);
});

test('Details opens the tab containing the booking at the time of the tap', () => {
  const scheduledAt = '2026-12-25T12:00:00Z';
  const start = Date.parse(scheduledAt);
  const booking = { status: 'confirmed' as const, scheduledAt, durationMinutes: 30 };
  assert.equal(homeSessionDetailsHref(booking, start - 1), '/sessions?tab=upcoming');
  assert.equal(homeSessionDetailsHref(booking, start), '/sessions?tab=live');
  assert.equal(homeSessionDetailsHref(booking, start + 1_800_000 - 1), '/sessions?tab=live');
  assert.equal(homeSessionDetailsHref(booking, start + 1_800_000), '/sessions?tab=past');
  assert.equal(homeSessionDetailsHref({ ...booking, scheduledAt: '' }, start), '/sessions?tab=upcoming');
  for (const tab of ['upcoming', 'live', 'past', 'saved'] as const) assert.equal(sessionTabFromParam(tab), tab);
  assert.equal(sessionTabFromParam(), 'upcoming');
  assert.equal(sessionTabFromParam('unknown'), 'upcoming');
});

test('Home switches from time until start to time remaining and only shows extension controls while live', () => {
  const scheduledAt = '2026-12-25T12:00:00Z';
  const start = Date.parse(scheduledAt);
  const booking = { status: 'confirmed' as const, scheduledAt, durationMinutes: 30 };
  const before = homeSessionCardState(booking, start - 18_000);
  assert.equal(before.phase, 'upcoming');
  assert.deepEqual(before.bubbles?.map(({ value }) => value), [0, 0, 18]);
  assert.deepEqual(homeSessionCardState(booking, start), {
    phase: 'active',
    bubbles: [
      { label: 'Days', value: 0 },
      { label: 'Minutes', value: 30 },
      { label: 'Seconds', value: 0 },
    ],
  });
  const end = start + 30 * 60_000;
  assert.deepEqual(homeSessionCardState(booking, end - 200).bubbles?.map(({ value }) => value), [0, 0, 1]);
  assert.deepEqual(homeSessionCardState(booking, end), { phase: 'ended', bubbles: null });

  const extended = homeSessionCardState({ ...booking, durationMinutes: 60 }, end);
  assert.equal(extended.phase, 'active');
  assert.deepEqual(extended.bubbles?.map(({ value }) => value), [0, 30, 0]);
});

test('Home does not show a live countdown for an unconfirmed or invalid booking', () => {
  const scheduledAt = '2026-12-25T12:00:00Z';
  const now = Date.parse(scheduledAt);
  assert.deepEqual(homeSessionCardState({ status: 'pending', scheduledAt, durationMinutes: 30 }, now), { phase: null, bubbles: null });
  assert.deepEqual(homeSessionCardState({ status: 'confirmed', scheduledAt: '', durationMinutes: 30 }, now), { phase: null, bubbles: null });
});

test('accepting one request leaves other rows enabled and ignores duplicate taps', async () => {
  let busy: ReadonlySet<string> = new Set();
  const acceptances = createPendingAcceptances((ids) => { busy = ids; });
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const opened: string[] = [];
  const a = acceptances.run('a', async (canNavigate) => {
    await first.promise;
    if (canNavigate()) opened.push('a');
  });
  assert.equal(busy.has('a'), true);
  assert.equal(busy.has('b'), false);
  await acceptances.run('a', async () => assert.fail('same booking started twice'));
  const b = acceptances.run('b', async (canNavigate) => {
    await second.promise;
    if (canNavigate()) opened.push('b');
  });
  assert.deepEqual([...busy], ['a', 'b']);
  first.resolve();
  await a;
  assert.deepEqual([...busy], ['b']);
  assert.deepEqual(opened, []);
  second.resolve();
  await b;
  assert.equal(busy.size, 0);
  assert.deepEqual(opened, ['b']);
});

test('a failed acceptance re-enables its row and leaving the screen prevents a late redirect', async () => {
  const acceptances = createPendingAcceptances(() => {});
  await assert.rejects(acceptances.run('a', async () => { throw new Error('offline'); }), /offline/);
  assert.equal(acceptances.has('a'), false);
  const pending = Promise.withResolvers<void>();
  const a = acceptances.run('a', async (canNavigate) => {
    await pending.promise;
    assert.equal(canNavigate(), false);
  });
  acceptances.invalidateNavigation();
  pending.resolve();
  await a;
  assert.equal(acceptances.has('a'), false);
});
