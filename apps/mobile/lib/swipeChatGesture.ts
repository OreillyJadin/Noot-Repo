export function shouldCaptureHorizontalSwipe(dx: number, dy: number, isOpen: boolean): boolean {
  return Math.abs(dx) >= 5 && Math.abs(dx) > Math.abs(dy) * 1.1 && (isOpen || dx < 0);
}

export function computeSwipeOffset(startOffset: number, dx: number, actionWidth: number, rowWidth: number): number {
  return Math.min(0, Math.max(-(rowWidth || actionWidth), startOffset + dx));
}

export function resolveSwipeEnd(
  offset: number,
  vx: number,
  _isOpen: boolean,
  actionWidth: number,
  rowWidth: number,
): 'clear' | 'open' | 'closed' {
  if (offset <= -Math.max(actionWidth * 2, rowWidth * 0.52) ||
      (offset <= -actionWidth * 1.4 && vx <= -0.6)) return 'clear';
  if (vx >= 0.25) return 'closed';
  if ((vx <= -0.25 && offset <= -16) || offset <= -actionWidth * 0.45) return 'open';
  return 'closed';
}
