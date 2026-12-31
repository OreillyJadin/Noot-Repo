// Run: pnpm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { create } from 'qrcode';
import { qrSvgPath, referralSignupUrl, tutorDeepLinkUrl, tutorProfileUrl, tutorShareMessage } from '../lib/tutorShare.ts';
import { decidePostAuthRoute, type AccountState } from '../lib/postAuthRoute.ts';
import { clearSharedTutor, loadSharedTutor, rememberSharedTutor, takeSharedTutor, tutorIdFromInitialUrl } from '../lib/tutorShareRoute.ts';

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

test('tutor and signup shares carry exactly one encoded referral parameter', () => {
  const id = 'tutor-123';
  const code = ' NOOT+A&B ';
  const tutorUrl = 'https://app.trynoot.com/tutor/tutor-123?ref=NOOT%2BA%26B';
  assert.equal(tutorProfileUrl(id, code), tutorUrl);
  assert.equal(tutorDeepLinkUrl(id, code), 'noot://tutor/tutor-123?ref=NOOT%2BA%26B');
  assert.equal(tutorShareMessage('Sara N.', id, code), `Check out Sara N. on noot: ${tutorUrl}`);
  assert.equal(referralSignupUrl(code), 'https://app.trynoot.com/signup?ref=NOOT%2BA%26B');
  assert.equal(referralSignupUrl('  '), 'https://app.trynoot.com/signup');
  assert.equal(tutorProfileUrl(id, ''), tutorProfileUrl(id));
  assert.equal(tutorIdFromInitialUrl(tutorUrl), id);
  assert.equal(tutorIdFromInitialUrl(tutorDeepLinkUrl(id, code)), id);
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

test('pending links are written to browser storage and consumed after a reload', (t) => {
  const now = 1_800_000_000_000;
  const ttl = 15 * 60 * 1000;
  const clock = t.mock.method(Date, 'now', () => now);
  const items = new Map<string, string>();
  const browser = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: {
      setItem: (key: string, id: string) => items.set(key, id),
      getItem: (key: string) => items.get(key) ?? null,
      removeItem: (key: string) => items.delete(key),
    } },
  });
  t.after(() => {
    if (browser) Object.defineProperty(globalThis, 'window', browser);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  rememberSharedTutor('tutor-123');
  const persisted = [...items];
  assert.equal(persisted.length, 1);
  assert.deepEqual(JSON.parse(persisted[0]![1]), { id: 'tutor-123', expiresAt: now + ttl });
  assert.equal(takeSharedTutor(), 'tutor-123');
  assert.equal(items.size, 0);
  // Start with storage populated but no pending intent in memory, as on a page reload.
  for (const [key, value] of persisted) items.set(key, value);
  clock.mock.mockImplementation(() => now + ttl - 1);
  assert.equal(takeSharedTutor(), 'tutor-123');
  assert.equal(takeSharedTutor(), undefined);

  const [key, value] = persisted[0]!;
  items.set(key, value);
  clock.mock.mockImplementation(() => now + ttl);
  assert.equal(takeSharedTutor(), undefined);
  assert.equal(items.size, 0);

  items.set(key, 'legacy-tutor-id');
  assert.equal(takeSharedTutor(), undefined);
  assert.equal(items.size, 0);

  rememberSharedTutor('abandoned');
  clearSharedTutor();
  assert.equal(items.size, 0);
  assert.equal(takeSharedTutor(), undefined);
});

test('pending link stays usable when accessing browser storage throws', (t) => {
  const browser = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { get localStorage(): never { throw new Error('storage disabled'); } },
  });
  t.after(() => {
    if (browser) Object.defineProperty(globalThis, 'window', browser);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  rememberSharedTutor('tutor-123');
  assert.equal(takeSharedTutor(), 'tutor-123');
  assert.equal(takeSharedTutor(), undefined);
  rememberSharedTutor('abandoned');
  clearSharedTutor();
  assert.equal(takeSharedTutor(), undefined);
});

const eligible: AccountState = {
  dateOfBirth: '2000-01-01', hasPassword: true, acceptedTerms: true, acceptedGuidelines: true, activeRole: 'student',
};
const readAccount = (account: AccountState | null = eligible) => async () => decidePostAuthRoute({ ok: true, account });
const signedIn = async () => 'student-123';
const tutorId = 'tutor-123';

test('shared profiles check account eligibility before loading tutor data', async () => {
  const noTutorFetch = async () => assert.fail('a blocked route must not fetch tutor data');
  assert.deepEqual(await loadSharedTutor(tutorId, async () => null, async () => assert.fail('signed out'), noTutorFetch), {
    status: 'signed-out',
  });
  for (const [account, route] of [
    [null, '/verified'],
    [{ ...eligible, dateOfBirth: null }, '/age_gate'],
    [{ ...eligible, dateOfBirth: new Date().toISOString().slice(0, 10) }, '/under_age'],
    [{ ...eligible, acceptedTerms: false }, '/accept_terms'],
    [{ ...eligible, acceptedGuidelines: false }, '/guidelines'],
  ] as const) {
    assert.deepEqual(await loadSharedTutor(tutorId, signedIn, readAccount(account), noTutorFetch), {
      status: 'gate', route,
    });
  }
  assert.deepEqual(await loadSharedTutor(tutorId, signedIn, async () => decidePostAuthRoute({ ok: false }), noTutorFetch), {
    status: 'error',
  });
});

test('eligible recipients load the URL’s tutor, in preview mode only for the owner', async () => {
  const getTutor = async (id: string) => ({ id });
  assert.deepEqual(await loadSharedTutor(tutorId, signedIn, readAccount(), getTutor), {
    status: 'profile', tutor: { id: tutorId }, isPreview: false,
  });
  assert.deepEqual(await loadSharedTutor(tutorId, async () => tutorId, readAccount(), getTutor), {
    status: 'profile', tutor: { id: tutorId }, isPreview: true,
  });
});

test('an absent tutor or failed lookup gets a distinct result, not a profile', async () => {
  assert.deepEqual(await loadSharedTutor(tutorId, signedIn, readAccount(), async () => null), { status: 'missing' });
  assert.deepEqual(await loadSharedTutor(tutorId, signedIn, readAccount(), async () => {
    throw new Error('offline');
  }), { status: 'error' });
});
