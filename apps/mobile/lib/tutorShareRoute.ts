import { POST_AUTH_GATES, type PostAuthRoute } from './postAuthRoute';

const STORAGE_KEY = 'noot.pendingSharedTutor';
let pendingTutorId: string | undefined;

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
  pendingTutorId = id;
  try {
    if (typeof window !== 'undefined') window.localStorage?.setItem(STORAGE_KEY, id);
  } catch { /* storage may be disabled */ }
}

export function takeSharedTutor(): string | undefined {
  let id = pendingTutorId;
  pendingTutorId = undefined;
  try {
    if (typeof window !== 'undefined') {
      const storage = window.localStorage;
      id ??= storage?.getItem(STORAGE_KEY) ?? undefined;
      storage?.removeItem(STORAGE_KEY);
    }
  } catch { /* fall back to memory */ }
  return id;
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
