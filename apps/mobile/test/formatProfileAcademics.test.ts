import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatProfileAcademics } from '../lib/formatProfileAcademics.ts';

test('formats the major and academic year with a spaced bullet and preserves casing', () => {
  assert.equal(formatProfileAcademics('Chemical Engineering', 'Sophomore'), 'Chemical Engineering • Sophomore');
});

test('omits the bullet when either field is missing or blank', () => {
  assert.equal(formatProfileAcademics('Chemical Engineering', null), 'Chemical Engineering');
  assert.equal(formatProfileAcademics(undefined, 'Sophomore'), 'Sophomore');
  assert.equal(formatProfileAcademics('  ', ' Sophomore '), 'Sophomore');
});

test('returns no subtitle when both fields are absent', () => {
  assert.equal(formatProfileAcademics(), '');
  assert.equal(formatProfileAcademics(null, ''), '');
});
