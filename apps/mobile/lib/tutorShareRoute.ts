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
}

export function takeSharedTutor(): string | undefined {
  const id = pendingTutorId;
  pendingTutorId = undefined;
  return id;
}
