export function isConversationCleared(
  clearedAt: string | null | undefined,
  lastMessageCreatedAt: string | null | undefined,
): boolean {
  const clearedTime = Date.parse(clearedAt ?? '');
  return Number.isFinite(clearedTime) &&
    (!lastMessageCreatedAt || Date.parse(lastMessageCreatedAt) <= clearedTime);
}
