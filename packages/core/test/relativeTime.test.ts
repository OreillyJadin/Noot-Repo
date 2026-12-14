import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatRelativeTime } from '../src/relativeTime.ts';

const NOW = Date.parse('2026-11-05T12:00:00.000Z');

test('formatRelativeTime shows Never for a missing timestamp', () => {
  assert.equal(formatRelativeTime(null, NOW), 'Never');
});

test('formatRelativeTime uses relative units', () => {
  assert.equal(formatRelativeTime(new Date(NOW - 2 * 60 * 1000).toISOString(), NOW), '2 minutes ago');
  assert.equal(formatRelativeTime(new Date(NOW - 3 * 60 * 60 * 1000).toISOString(), NOW), '3 hours ago');
});

test('formatRelativeTime reports recent activity as now', () => {
  assert.equal(formatRelativeTime(new Date(NOW - 30_000).toISOString(), NOW), 'now');
});

test('formatRelativeTime matches Intl phrasing for days, weeks, months and years', () => {
  const day = 24 * 60 * 60 * 1000;
  assert.equal(formatRelativeTime(new Date(NOW - 60 * 1000).toISOString(), NOW), '1 minute ago');
  assert.equal(formatRelativeTime(new Date(NOW - day).toISOString(), NOW), 'yesterday');
  assert.equal(formatRelativeTime(new Date(NOW - 3 * day).toISOString(), NOW), '3 days ago');
  assert.equal(formatRelativeTime(new Date(NOW - 7 * day).toISOString(), NOW), 'last week');
  assert.equal(formatRelativeTime(new Date(NOW - 45 * day).toISOString(), NOW), 'last month');
  assert.equal(formatRelativeTime(new Date(NOW - 90 * day).toISOString(), NOW), '3 months ago');
  assert.equal(formatRelativeTime(new Date(NOW - 800 * day).toISOString(), NOW), '2 years ago');
  assert.equal(formatRelativeTime(new Date(NOW + 2 * day).toISOString(), NOW), 'in 2 days');
});

test('formatRelativeTime does not depend on Intl.RelativeTimeFormat (missing on Hermes)', () => {
  const original = Intl.RelativeTimeFormat;
  // @ts-expect-error simulate Hermes
  delete Intl.RelativeTimeFormat;
  try {
    assert.equal(formatRelativeTime(new Date(NOW - 40 * 24 * 60 * 60 * 1000).toISOString(), NOW), 'last month');
  } finally {
    Intl.RelativeTimeFormat = original;
  }
});
