import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canNavigateDailyCall, formatComputerEmailBody, formatComputerSharePayload, parseDailyCall, videoJoinState } from '../lib/videoSession.ts';
import { tutorSessionDrafts } from '../lib/sessionDrafts.ts';
import { openDailyInBrowser } from '../lib/DailyCallPanel.web.tsx';

const start = Date.parse('2026-11-15T18:00:00Z');
const booking = { sessionType: 'video' as const, status: 'confirmed' as const,
  scheduledAt: new Date(start).toISOString(), durationMinutes: 60,
  videoLinkSentAt: new Date(start - 3600_000).toISOString(), dailyRoomName: 'noot-abcd1234', dailyRoomDeletedAt: null };

test('video join waits for accepted session, published link, and opening time', () => {
  assert.equal(videoJoinState(null, start).enabled, false);
  assert.equal(videoJoinState({ ...booking, videoLinkSentAt: null }, start).enabled, false);
  assert.equal(videoJoinState({ ...booking, dailyRoomName: null }, start).enabled, false);
  assert.equal(videoJoinState({ ...booking, status: 'pending' }, start).enabled, false);
  assert.equal(videoJoinState({ ...booking, sessionType: 'in_person' }, start).enabled, false);
  assert.equal(videoJoinState(booking, start - 3600_001).label, 'Link arrives 1 hour before');
  assert.equal(videoJoinState(booking, start - 3600_000).enabled, true);
});

test('video join closes after grace period or cancellation and handles invalid dates', () => {
  assert.equal(videoJoinState(booking, start + 90 * 60_000).label, 'Join video session');
  assert.equal(videoJoinState(booking, start + 90 * 60_000 + 1).enabled, false);
  assert.equal(videoJoinState({ ...booking, status: 'cancelled' }, start).enabled, false);
  assert.equal(videoJoinState({ ...booking, dailyRoomDeletedAt: new Date(start).toISOString() }, start).enabled, false);
  assert.equal(videoJoinState({ ...booking, scheduledAt: 'invalid' }, start).enabled, false);
});

test('virtual quick reply distinguishes an unpublished link from one that is ready', () => {
  const context = { studentFirstName: '', tutorFirstName: '', course: '', location: '', when: '', sessionType: 'video' as const };
  const drafts = tutorSessionDrafts({
    ...context,
    dailyRoomName: booking.dailyRoomName,
    videoLinkSentAt: booking.videoLinkSentAt,
  });
  const virtual = drafts.find((d) => d.key === 'virtual')!;
  assert.equal(virtual.label, 'Virtual session setup');
  assert.match(virtual.text, /Your private link is ready/);
  assert.match(virtual.text, /Meeting code: NOOT-ABCD1234/);
  assert.doesNotMatch(virtual.text, /1 hour before/);
  assert.doesNotMatch(virtual.text, /https:|\?t=/);
  assert.deepEqual(drafts.slice(1).map((d) => d.key), ['location', 'intro', 'bring']);
  const notReady = tutorSessionDrafts(context)[0]!;
  assert.match(notReady.text, /1 hour before/);
  assert.doesNotMatch(notReady.text, /undefined|null|NOOT-/);
});

test('embedded join uses core, preserves a browser fallback, and refreshes readiness', () => {
  const code = readFileSync(new URL('../lib/JoinVideoButton.tsx', import.meta.url), 'utf8');
  const screen = readFileSync(new URL('../app/video_call.tsx', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../lib/DailyCallPanel.tsx', import.meta.url), 'utf8');
  assert.match(screen, /api\.bookings\.joinVideo\(bookingId\)/);
  assert.match(panel, /WebBrowser\.openBrowserAsync\(url\)/);
  assert.match(screen, /openDailyInBrowser\(call\.url\)/);
  assert.match(code, /pathname: '\/video_call', params: \{ bookingId \}/);
  assert.match(code, /Alert\.alert\('Video session'/);
  assert.match(code, /disabled=\{busy \|\| \(!loadFailed && !state\.enabled\)\}/);
  assert.match(code, /setInterval\(refresh, 30_000\)/);
  assert.doesNotMatch(code, /@supabase/);
});

test('the video call disables the stack swipe so it does not interrupt whiteboard strokes', () => {
  const layout = readFileSync(new URL('../app/_layout.tsx', import.meta.url), 'utf8');
  assert.match(layout, /<Stack\.Screen name="video_call" options=\{\{ gestureEnabled: false \}\} \/>/);
});

test('call panel only loads HTTPS token-bearing Daily URLs for its booking room', () => {
  const room = 'noot-abcd1234';
  const url = `https://noot.daily.co/${room}?t=test-token`;
  assert.deepEqual(parseDailyCall(url, room), { url, simulated: false });
  assert.equal(parseDailyCall(`https://noot-sim.daily.co/${room}?t=sim`, room).simulated, true);
  for (const invalid of [
    url.replace('https:', 'http:'), url.replace('noot.daily.co', 'noot.daily.co.example.org'),
    url.replace('noot.daily.co', 'user@noot.daily.co'), url.replace(room, 'wrong-room'),
    url.replace('?t=test-token', ''),
  ]) assert.throws(() => parseDailyCall(invalid, room));
});

test('Daily WebView allows internal subframes and about:blank without loosening top-frame origin checks', () => {
  const origin = 'https://noot.daily.co';
  assert.equal(canNavigateDailyCall(origin, { url: 'about:blank', isTopFrame: true }), true);
  assert.equal(canNavigateDailyCall(origin, { url: `${origin}/noot-abcd1234`, isTopFrame: true }), true);
  for (const url of [`blob:${origin}/media`, 'https://daily-helper.example/embed']) {
    assert.equal(canNavigateDailyCall(origin, { url, isTopFrame: false }), true);
    assert.equal(canNavigateDailyCall(origin, { url, isTopFrame: true }), false);
    assert.equal(canNavigateDailyCall(origin, { url }), false);
  }
});

test('Daily browser fallback throws if popup was blocked and clears opener before navigating', () => {
  const url = 'https://noot.daily.co/noot-abcd1234?t=test-token';
  assert.throws(() => openDailyInBrowser(url, () => null), /Could not open the browser/);
  let navigated = '';
  const tab = { opener: {}, location: { replace: (next: string) => {
    assert.equal(tab.opener, null);
    navigated = next;
  } } };
  openDailyInBrowser(url, () => tab);
  assert.equal(navigated, url);
});

test('computer share payload includes branded instructions and the uppercase meeting code', () => {
  const url = 'https://noot.daily.co/noot-abcd1234?t=test-token';
  const { title, subject, message } = formatComputerSharePayload(url, booking.dailyRoomName);
  assert.equal(title, 'Noot — Computer Screen-Share Link');
  assert.equal(subject, 'Your Noot computer screen-share link');
  assert.match(message, /^Noot — Computer Screen-Share Access\n/);
  assert.ok(message.includes('To join your Noot tutoring session and share your screen, please open the private link below on your computer.'));
  assert.match(message, /mic and camera start off to avoid echo/);
  assert.ok(message.split('\n').includes(url));
  assert.match(message, /^Meeting code: NOOT-ABCD1234$/m);
  assert.match(message, /private to your Noot account and expires shortly after the session ends\. Do not forward it\./);
  assert.match(message, /— Noot \(trynoot\.com\)$/);
});

test('computer share payload omits the meeting code when the room name is missing', () => {
  const url = 'https://noot.daily.co/noot-abcd1234?t=test-token';
  for (const roomName of [undefined, null, '']) {
    const { message } = formatComputerSharePayload(url, roomName);
    assert.ok(message.split('\n').includes(url));
    assert.doesNotMatch(message, /Meeting code:/);
  }
});

test('computer share uses the directive and passes branded content to the native share sheet', () => {
  const code = readFileSync(new URL('../lib/JoinVideoButton.tsx', import.meta.url), 'utf8');
  assert.ok(code.includes('label="Want to share your screen? Click here to forward a computer access link."'));
  assert.match(code, /formatComputerSharePayload\(url, booking\?\.dailyRoomName\)/);
  assert.match(code, /Share\.share\(\{ title, message \}, \{ subject \}\)/);
  assert.match(code, /expires shortly after the session ends/);
  assert.match(code, /device: 'computer', shortLink: true/);
  assert.match(code, /Platform\.OS === 'web'/);
  assert.match(code, /isAvailableAsync\(\)/);
  assert.match(code, /isHtml: true/);
  assert.match(code, /Platform\.OS === 'android'/);
  assert.match(code, /Asset\.loadAsync\(require\('\.\.\/\.\.\/\.\.\/supabase\/assets\/noot-banner\.png'\)\)/);
  assert.match(code, /body: message, attachments: \[banner\.localUri\]/);
  assert.match(code, /setWebShareMessage\(message\)/);
  assert.match(code, /<Text selectable[^>]*>\{webShareMessage\}/);
  assert.doesNotMatch(code, /AbortError/);
});

test('computer email uses the short link and places the public banner after the existing copy', () => {
  const url = 'https://project.supabase.co/functions/v1/j?c=Test0123456789abcdefgh';
  const banner = 'https://project.supabase.co/storage/v1/object/public/email-assets/noot-banner.png';
  const body = formatComputerEmailBody(url, banner, 'noot-<test>');
  assert.ok(body.includes(`<a href="${url}">Access your Noot tutoring session</a>`));
  assert.match(body, /Meeting code: NOOT-&lt;TEST&gt;/);
  assert.match(body, /mic and camera start off to avoid echo/);
  assert.match(body, /Do not forward it\.<\/p>/);
  assert.ok(body.includes(`— Noot (trynoot.com)</p><img src="${banner}"`));
  assert.match(body, /<img [^>]+>$/);
});
