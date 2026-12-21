import { sign } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const apiOrigin = 'https://api.appstoreconnect.apple.com';
const screenshotOrigin = 'https://tf-feedback.itunes.apple.com';
const recentBuildLimit = 10;

type Resource<T> = {
  id: string;
  attributes: T;
  relationships?: { build?: { data?: { id: string } } };
};
type Page<T> = { data: T; links?: { next?: string | null } };
type Build = { version: string; uploadedDate: string };
type Feedback = {
  createdDate: string;
  comment: string | null;
  deviceModel: string | null;
  osVersion: string | null;
  screenshots?: { url: string }[];
};
type Asset = { file: string | null; error?: string };

function ascToken() {
  const { ASC_ISSUER_ID: iss, ASC_KEY_ID: kid, ASC_PRIVATE_KEY: key } = process.env;
  if (!iss || !kid || !key) {
    throw new Error('Bind ASC_ISSUER_ID, ASC_KEY_ID, and ASC_PRIVATE_KEY in the environment.');
  }
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const payload = [
    encode({ alg: 'ES256', kid, typ: 'JWT' }),
    encode({ iss, iat, exp: iat + 600, aud: 'appstoreconnect-v1' }),
  ].join('.');
  try {
    const signature = sign('sha256', Buffer.from(payload), {
      key: key.replace(/\\n/g, '\n'),
      dsaEncoding: 'ieee-p1363',
    });
    return `${payload}.${signature.toString('base64url')}`;
  } catch {
    throw new Error('Could not sign with ASC_PRIVATE_KEY; check that it is the ASC .p8 PEM.');
  }
}

export async function collectFeedback(
  bundleId: string,
  outputRoot: string,
  token: () => string,
  request: typeof fetch = fetch,
) {
  async function get(url: URL, label: string, headers?: HeadersInit) {
    let response: Response;
    try {
      response = await request(url, { headers, redirect: 'error', signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new Error(`${label}: request failed (network, timeout, or unexpected redirect)`);
    }
    if (!response.ok) throw new Error(`${label}: HTTP ${response.status}`);
    return response;
  }

  async function json<T>(path: string, label: string): Promise<Page<T>> {
    const url = new URL(path, apiOrigin);
    if (url.origin !== apiOrigin || url.username || url.password) {
      throw new Error(`${label}: unexpected ASC URL`);
    }
    const response = await get(url, label, { Authorization: `Bearer ${token()}` });
    try {
      return await response.json() as Page<T>;
    } catch {
      throw new Error(`${label}: invalid JSON`);
    }
  }

  async function list<T>(path: string, label: string, limit = Infinity) {
    const rows: T[] = [];
    let next: string | null | undefined = path;
    while (next && rows.length < limit) {
      const page: Page<T[]> = await json<T[]>(next, label);
      rows.push(...page.data);
      next = page.links?.next;
    }
    return rows.slice(0, limit);
  }

  function endpoint(path: string, params: Record<string, string>) {
    return `${path}?${new URLSearchParams(params)}`;
  }

  const [app] = await list<Resource<{ bundleId: string }>>(endpoint('/v1/apps', {
    'filter[bundleId]': bundleId,
  }), 'Find Noot app', 1);
  if (!app || app.attributes.bundleId !== bundleId) throw new Error('Noot app not found in ASC.');
  const appPath = `/v1/apps/${encodeURIComponent(app.id)}`;
  const builds = (await list<Resource<Build>>(endpoint('/v1/builds', {
    'filter[app]': app.id,
    sort: '-uploadedDate',
    limit: String(recentBuildLimit),
  }), 'List recent builds', recentBuildLimit)).map(({ id, attributes }) => ({
    id, version: attributes.version, uploadedDate: attributes.uploadedDate,
  }));
  const recentIds = new Set(builds.map(build => build.id));
  const [crashes, screenshotFeedback] = await Promise.all(['Crash', 'Screenshot'].map(async kind => {
    if (!builds.length) return [];
    const rows = await list<Resource<Feedback>>(endpoint(`${appPath}/betaFeedback${kind}Submissions`, {
      include: 'build',
      limit: '50',
    }), `List ${kind.toLowerCase()} feedback`);
    return rows.filter(row => recentIds.has(row.relationships?.build?.data?.id ?? ''));
  }));

  await mkdir(outputRoot, { recursive: true, mode: 0o700 });
  const outputDir = await mkdtemp(join(outputRoot, 'run-'));
  let artifactFailures = 0;
  let crashLogs = 0;
  let screenshots = 0;
  const save = (file: string, data: string | Uint8Array) =>
    writeFile(join(outputDir, file), data, { mode: 0o600, flag: 'wx' });

  async function artifact(download: () => Promise<string>, failure: string): Promise<Asset> {
    try {
      return { file: await download() };
    } catch {
      artifactFailures++;
      return { file: null, error: failure };
    }
  }

  function feedback({ id, attributes, relationships }: Resource<Feedback>) {
    return {
      id,
      buildId: relationships?.build?.data?.id,
      createdDate: attributes.createdDate,
      comment: attributes.comment,
      deviceModel: attributes.deviceModel,
      osVersion: attributes.osVersion,
    };
  }

  const crashSubmissions = [];
  for (const [index, row] of crashes.entries()) {
    const file = `crash-${index + 1}.ips`;
    const crashLog = await artifact(async () => {
      const { data } = await json<Resource<{ logText: string }>>(
        `/v1/betaFeedbackCrashSubmissions/${encodeURIComponent(row.id)}/crashLog`, 'Download crash log',
      );
      if (!data?.attributes.logText?.trim()) throw new Error('Empty crash log');
      await save(file, data.attributes.logText);
      crashLogs++;
      return file;
    }, 'Could not download or save crash log');
    crashSubmissions.push({ ...feedback(row), crashLog });
  }

  const screenshotSubmissions = [];
  for (const [rowIndex, row] of screenshotFeedback.entries()) {
    const images: Asset[] = [];
    for (const [imageIndex, image] of (row.attributes.screenshots ?? []).entries()) {
      images.push(await artifact(async () => {
        const url = new URL(image.url);
        if (url.origin !== screenshotOrigin || url.username || url.password) {
          throw new Error('Unexpected screenshot URL');
        }
        const response = await get(url, 'Download screenshot');
        const contentType = response.headers.get('content-type')?.split(';')[0];
        const extension = contentType === 'image/jpeg' ? 'jpg'
          : contentType === 'image/png' ? 'png' : 'image';
        if (!contentType?.startsWith('image/')) throw new Error('Not an image');
        const file = `screenshot-${rowIndex + 1}-${imageIndex + 1}.${extension}`;
        await save(file, new Uint8Array(await response.arrayBuffer()));
        screenshots++;
        return file;
      }, 'Could not download or save screenshot (the signed link may have expired)'));
    }
    screenshotSubmissions.push({ ...feedback(row), images });
  }

  const allFeedback = [...crashSubmissions, ...screenshotSubmissions];
  const counts = {
    builds: builds.length,
    crashSubmissions: crashSubmissions.length,
    crashLogs,
    screenshotSubmissions: screenshotSubmissions.length,
    screenshots,
    comments: allFeedback.filter(row => row.comment?.trim()).length,
    textOnlySubmissions: screenshotSubmissions.filter(row => !row.images.length && row.comment?.trim()).length,
    artifactFailures,
  };
  const summary = {
    bundleId, fetchedAt: new Date().toISOString(), builds, counts, crashSubmissions, screenshotSubmissions,
  };
  await save('summary.json', `${JSON.stringify(summary, null, 2)}\n`);
  return { outputDir, counts };
}

async function main() {
  const appConfig = JSON.parse(await readFile(new URL('../apps/mobile/app.json', import.meta.url), 'utf8'));
  const outputRoot = fileURLToPath(new URL('../testflight-feedback/', import.meta.url));
  const { outputDir, counts } = await collectFeedback(appConfig.expo.ios.bundleIdentifier, outputRoot, ascToken);
  console.log(`Saved TestFlight summary to ${join(outputDir, 'summary.json')}`);
  console.log(JSON.stringify(counts));
  if (counts.artifactFailures) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : 'TestFlight feedback fetch failed');
    process.exitCode = 1;
  });
}
