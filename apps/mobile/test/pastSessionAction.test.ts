import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pastSessionAction } from '../lib/pastSessionAction.ts';

const hour = 60 * 60 * 1000;
const scheduledAt = '2026-09-01T12:00:00.000Z';
const end = Date.parse(scheduledAt) + hour;
const completionClaimedAt = new Date(end).toISOString();
const booking = {
  scheduledAt,
  durationMinutes: 60,
  status: 'confirmed',
  disputeStatus: 'none',
  noShowClaimedAt: null,
  completionClaimedAt: null,
  completionObjectedAt: null,
} as const;

test('an open completion objection takes precedence over a no-show report', () => {
  const claimed = { ...booking, completionClaimedAt };
  assert.equal(pastSessionAction(claimed, true, end), 'object-to-completion');
  assert.equal(pastSessionAction(claimed, false, end), 'object-to-completion');
  assert.equal(pastSessionAction(claimed, true, end + 24 * hour), 'object-to-completion');
});

test('an expired objection does not hide an eligible no-show report', () => {
  const claimed = { ...booking, completionClaimedAt };
  assert.equal(pastSessionAction(claimed, true, end + 24 * hour + 1), 'report-no-show');
  assert.equal(pastSessionAction(claimed, false, end + 24 * hour + 1), null);
  assert.equal(pastSessionAction(claimed, true, end + 48 * hour + 1), null);
});

test('a no-show report still requires a resolved tutor and an elapsed session within 48 hours', () => {
  assert.equal(pastSessionAction(booking, false, end), null);
  assert.equal(pastSessionAction(booking, true, end - 1), null);
  assert.equal(pastSessionAction(booking, true, end), 'report-no-show');
  assert.equal(pastSessionAction(booking, true, end + 48 * hour), 'report-no-show');
  assert.equal(pastSessionAction(booking, true, end + 48 * hour + 1), null);
});

test('existing no-show claims, disputes and non-confirmed sessions suppress the action', () => {
  for (const state of [
    { noShowClaimedAt: completionClaimedAt },
    { disputeStatus: 'flagged' },
    { disputeStatus: 'resolved' },
    { status: 'cancelled' },
    { status: 'completed' },
    { status: 'no_show' },
  ] as const) {
    assert.equal(pastSessionAction({ ...booking, completionClaimedAt, ...state }, true, end), null);
  }
});

test('an already-objected completion does not reopen the completion objection', () => {
  const objected = { ...booking, completionClaimedAt, completionObjectedAt: completionClaimedAt };
  assert.equal(pastSessionAction(objected, true, end), 'report-no-show');
  assert.equal(pastSessionAction({ ...objected, disputeStatus: 'flagged' }, true, end), null);
});
