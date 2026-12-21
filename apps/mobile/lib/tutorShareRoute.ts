import { POST_AUTH_GATES, type PostAuthRoute } from './postAuthRoute';

const STORAGE_KEY = 'noot.pendingSharedTutor';
const INTENT_TTL_MS = 15 * 60 * 1000;
type SharedTutorIntent = { id: string; expiresAt: number };
let pendingTutor: SharedTutorIntent | undefined;

export function tutorIdFromInitialUrl(url: string): string | undefined {
  const match = /^(?:noot:\/{2,3}|https:\/\/(?:app\.)?trynoot\.com\/|exps?:\/\/[^/?#]+\/--\/)tutor\/([^/?#]+)\/?(?:[?#]|$)/i.exec(url);
  if (!match?.[1]) return;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
}

export function rememberSharedTutor(id: string) {
  pendingTutor = { id, expiresAt: Date.now() + INTENT_TTL_MS };
  try {
    if (typeof window !== 'undefined') window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(pendingTutor));
  } catch { /* storage may be disabled */ }
}

export function clearSharedTutor() {
  pendingTutor = undefined;
  try {
    if (typeof window !== 'undefined') window.localStorage?.removeItem(STORAGE_KEY);
  } catch { /* storage may be disabled */ }
}

export function takeSharedTutor(): string | undefined {
  let intent: unknown = pendingTutor;
  try {
    if (!intent && typeof window !== 'undefined') {
      const stored = window.localStorage?.getItem(STORAGE_KEY);
      if (stored) intent = JSON.parse(stored);
    }
  } catch { /* ignore unavailable or malformed storage */ }
  finally {
    clearSharedTutor();
  }
  if (intent && typeof intent === 'object'
    && 'id' in intent && typeof intent.id === 'string' && intent.id
    && 'expiresAt' in intent && typeof intent.expiresAt === 'number'
    && Number.isFinite(intent.expiresAt) && intent.expiresAt > Date.now()) return intent.id;
  return undefined;
}

export async function loadSharedTutor<T>(
  id: string,
  getUserId: () => Promise<string | null>,
  readAccount: () => Promise<PostAuthRoute>,
  getTutor: (id: string) => Promise<T | null>,
) {
  try {
    const userId = await getUserId();
    if (!userId) return { status: 'signed-out' } as const;
    const account = await readAccount();
    if (account.kind === 'unavailable') return { status: 'error' } as const;
    if (account.kind !== 'home') return { status: 'gate', route: POST_AUTH_GATES[account.kind] } as const;
    const tutor = await getTutor(id);
    return tutor == null ? { status: 'missing' } as const : { status: 'profile', tutor, isPreview: id === userId } as const;
  } catch {
    return { status: 'error' } as const;
  }
}
