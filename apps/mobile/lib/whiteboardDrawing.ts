import type { WhiteboardDrawing, WhiteboardStroke } from '@noot/core';

const MAX_COORDINATES = 512;

export type PendingStroke = { localId: number; drawing: WhiteboardDrawing };

export function createStrokeSaveQueue() {
  let tail = Promise.resolve();
  return <T>(save: () => Promise<T>): Promise<T> => {
    const result = tail.then(save);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

export function settlePendingStroke(pending: PendingStroke[], localId: number): PendingStroke[] {
  return pending.filter((stroke) => stroke.localId !== localId);
}

export function appendPoint(points: number[], x: number, y: number, width: number, height: number): number[] {
  if (!(width > 0 && height > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return points;
  const normalize = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 10_000) / 10_000;
  const nextX = normalize(x / width);
  const nextY = normalize(y / height);
  if (points.length && Math.hypot(nextX - points.at(-2)!, nextY - points.at(-1)!) < 0.003) return points;
  const sampled = points.length >= MAX_COORDINATES ? points.filter((_, i) => i % 4 < 2) : points;
  return [...sampled, nextX, nextY];
}

export function mergeStrokes(current: WhiteboardStroke[], incoming: WhiteboardStroke[]): WhiteboardStroke[] {
  const strokes = new Map(current.map((stroke) => [stroke.id, stroke]));
  for (const stroke of incoming) strokes.set(stroke.id, stroke);
  return [...strokes.values()].sort((a, b) => a.id - b.id);
}
