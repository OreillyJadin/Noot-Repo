export function shouldCaptureHorizontalSwipe(dx: number, dy: number, isOpen: boolean): boolean {
  return Math.abs(dx) >= 5 && Math.abs(dx) > Math.abs(dy) * 1.1 && (isOpen || dx < 0);
}

export function computeSwipeOffset(startOffset: number, dx: number, actionWidth: number, rowWidth: number): number {
  return Math.min(0, Math.max(-(rowWidth || actionWidth), startOffset + dx));
}

export function resolveSwipeEnd(
  offset: number,
  vx: number,
  actionWidth: number,
  rowWidth: number,
): 'clear' | 'open' | 'closed' {
  if (vx >= 0.25) return 'closed';
  if (rowWidth > actionWidth && offset <= -Math.max(actionWidth, rowWidth * 0.72)) return 'clear';
  if ((vx <= -0.25 && offset <= -16) || offset <= -actionWidth * 0.45) return 'open';
  return 'closed';
}
