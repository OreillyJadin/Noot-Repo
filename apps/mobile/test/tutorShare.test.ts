// Run: pnpm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { create } from 'qrcode';
import { qrSvgPath, tutorDeepLinkUrl, tutorProfileUrl, tutorShareMessage } from '../lib/tutorShare.ts';
import { rememberSharedTutor, takeSharedTutor, tutorIdFromInitialUrl } from '../lib/tutorShareRoute.ts';

test('share links encode the tutor id in a single path segment', () => {
  assert.equal(tutorProfileUrl('tutor-123'), 'https://app.trynoot.com/tutor/tutor-123');
  assert.equal(tutorProfileUrl('a/b #'), 'https://app.trynoot.com/tutor/a%2Fb%20%23');
  assert.equal(tutorDeepLinkUrl('a/b #'), 'noot://tutor/a%2Fb%20%23');
  assert.equal(tutorShareMessage('Sara N.', 'tutor-123'), 'Check out Sara N. on noot: https://app.trynoot.com/tutor/tutor-123');
});

test('the QR path matches the link’s QR matrix, leaving four clear modules on every side', () => {
  const url = tutorProfileUrl('008b3093-6d8f-4415-a37d-904e635c35dd');
  const { size, path } = qrSvgPath(url);
  const { modules } = create(url, { errorCorrectionLevel: 'M' });
  const dark = new Set(Array.from(path.matchAll(/M(\d+) (\d+)h1v1h-1z/g), ([, x, y]) => `${x},${y}`));
  assert.equal(size, modules.size + 8);
  assert.equal(dark.size, modules.data.reduce((count, module) => count + module, 0));
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      assert.equal(dark.has(`${x + 4},${y + 4}`), Boolean(modules.get(y, x)));
    }
  }
});

test('an empty or too-long payload cannot produce a QR path', () => {
  assert.throws(() => qrSvgPath(''));
  assert.throws(() => qrSvgPath('z'.repeat(4000)));
});

test('native cold starts keep the tutor id for real tutor links only', () => {
  assert.equal(tutorIdFromInitialUrl(tutorProfileUrl('tutor-123')), 'tutor-123');
  assert.equal(tutorIdFromInitialUrl(tutorDeepLinkUrl('a/b #')), 'a/b #');
  assert.equal(tutorIdFromInitialUrl('https://trynoot.com/tutor/tutor-123/'), 'tutor-123');
  assert.equal(tutorIdFromInitialUrl('exp://127.0.0.1:8081/--/tutor/tutor-123'), 'tutor-123');
  assert.equal(tutorIdFromInitialUrl('https://app.trynoot.com/tutor/'), undefined);
  assert.equal(tutorIdFromInitialUrl('noot://tutor/%AA'), undefined);
  assert.equal(tutorIdFromInitialUrl('noot://signin?next=/tutor/tutor-123'), undefined);
  assert.equal(tutorIdFromInitialUrl('https://app.trynoot.com.example.org/tutor/tutor-123'), undefined);
});

test('after auth, the latest shared tutor destination is consumed once', () => {
  assert.equal(takeSharedTutor(), undefined);
  rememberSharedTutor('older');
  rememberSharedTutor('latest');
  assert.equal(takeSharedTutor(), 'latest');
  assert.equal(takeSharedTutor(), undefined);
});
