import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collectFeedback } from '../../../scripts/testflight_feedback.mts';

test('TestFlight collection reads recent submissions, including text, without leaking authorization to images', async () => {
  const root = await mkdtemp(join(tmpdir(), 'noot-testflight-test-'));
  const submission = (id: string, buildId: string, attributes: object) => ({
    id,
    attributes,
    relationships: { build: { data: { id: buildId } } },
  });
  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const { pathname, searchParams } = url;
    const authorization = new Headers(init?.headers).get('Authorization');
    assert.equal(init?.redirect, 'error');
    if (url.hostname === 'tf-feedback.itunes.apple.com') {
      assert.equal(authorization, null);
      if (pathname === '/expired') return new Response(null, { status: 403 });
      assert.equal(pathname, '/image');
      return new Response('image bytes', { headers: { 'content-type': 'image/jpeg' } });
    }
    assert.equal(url.origin, 'https://api.appstoreconnect.apple.com');
    assert.equal(authorization, 'Bearer mock-token');
    switch (pathname) {
      case '/v1/apps':
        assert.equal(searchParams.get('filter[bundleId]'), 'test.noot');
        return Response.json({ data: [{ id: 'app-id', attributes: { bundleId: 'test.noot' } }] });
      case '/v1/builds':
        assert.equal(searchParams.get('filter[app]'), 'app-id');
        assert.equal(searchParams.get('sort'), '-uploadedDate');
        return Response.json({ data: [{ id: 'recent', attributes: { version: '14', uploadedDate: '2026-10-01' } }] });
      case '/v1/apps/app-id/betaFeedbackCrashSubmissions':
        assert.equal(searchParams.get('include'), 'build');
        return Response.json({ data: [
          submission('crash', 'recent', { comment: 'App closed' }),
          submission('old-crash', 'old', { comment: 'Unrelated' }),
        ] });
      case '/v1/apps/app-id/betaFeedbackScreenshotSubmissions':
        if (searchParams.get('cursor') === 'next') {
          return Response.json({ data: [submission('text', 'recent', { comment: 'The page loaded slowly' })] });
        }
        assert.equal(searchParams.get('include'), 'build');
        return Response.json({
          data: [submission('screenshot', 'recent', {
            comment: 'See screenshots', email: 'tester@example.invalid',
            screenshots: [
              { url: 'https://tf-feedback.itunes.apple.com/image?secret=mock-link' },
              { url: 'https://tf-feedback.itunes.apple.com/expired?secret=mock-link' },
            ],
          })],
          links: { next: `${url.origin}${pathname}?cursor=next` },
        });
      case '/v1/betaFeedbackCrashSubmissions/crash/crashLog':
        return Response.json({ data: { attributes: { logText: 'crash stack' } } });
      default:
        assert.fail(`Unexpected endpoint: ${pathname}`);
    }
  };

  try {
    const { outputDir, counts } = await collectFeedback('test.noot', root, () => 'mock-token', mockFetch);
    assert.deepEqual(counts, {
      builds: 1, crashSubmissions: 1, crashLogs: 1, screenshotSubmissions: 2,
      screenshots: 1, comments: 3, textOnlySubmissions: 1, artifactFailures: 1,
    });
    const summaryPath = join(outputDir, 'summary.json');
    const raw = await readFile(summaryPath, 'utf8');
    assert.doesNotMatch(raw, /mock-link|mock-token|tester@example\.invalid|old-crash/);
    assert.match(raw, /The page loaded slowly/);
    const summary = JSON.parse(raw);
    const crash = summary.crashSubmissions[0];
    const [saved, missing] = summary.screenshotSubmissions[0].images;
    assert.equal(await readFile(join(outputDir, crash.crashLog.file), 'utf8'), 'crash stack');
    assert.equal(await readFile(join(outputDir, saved.file), 'utf8'), 'image bytes');
    assert.equal(missing.file, null);
    assert.match(missing.error, /Could not download/);
    if (process.platform !== 'win32') assert.equal((await stat(summaryPath)).mode & 0o077, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
