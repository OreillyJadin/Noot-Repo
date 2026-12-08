// Run: pnpm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionLabel } from '../lib/appVersion.ts';

test('the label shows the marketing version and native build number', () => {
  assert.equal(versionLabel('1.0.4', '30'), 'v1.0.4 (30)');
  assert.equal(versionLabel(' 1.0.4 ', ' 12 '), 'v1.0.4 (12)');
});

test('an unknown build still reads as a version', () => {
  assert.equal(versionLabel('1.0.4', undefined), 'v1.0.4');
  assert.equal(versionLabel('1.0.4', null), 'v1.0.4');
  assert.equal(versionLabel('1.0.4', ''), 'v1.0.4');
  assert.equal(versionLabel('1.0.4', '   '), 'v1.0.4');
});

test('without config, the label falls back to the native build or dev', () => {
  assert.equal(versionLabel(undefined, '30'), 'build 30');
  assert.equal(versionLabel('   ', null), 'dev');
});
