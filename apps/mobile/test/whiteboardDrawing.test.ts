import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendPoint, createStrokeSaveQueue, mergeStrokes, settlePendingStroke } from '../lib/whiteboardDrawing.ts';

test('drawing coordinates are normalized across viewport sizes and clamped at the edges', () => {
  assert.deepEqual(appendPoint([], 75, 200, 300, 400), [0.25, 0.5]);
  assert.deepEqual(appendPoint([], 150, 100, 600, 200), [0.25, 0.5]);
  assert.deepEqual(appendPoint([], -10, 450, 300, 400), [0, 1]);
  assert.deepEqual(appendPoint([], 0, 0, 0, 0), []);
  assert.deepEqual(appendPoint([], NaN, 0, 300, 400), []);
});

test('long strokes stay under the server limit without losing the newest point', () => {
  let points: number[] = [];
  for (let i = 0; i < 1000; i++) {
    points = appendPoint(points, i % 2 ? 100 : 0, 0, 100, 100);
    assert.ok(points.length <= 512);
    assert.equal(points.length % 2, 0);
  }
  assert.deepEqual(points.slice(-2), [1, 0]);
  assert.equal(appendPoint(points, 100, 0, 100, 100), points);
});

test('snapshot, insert response, and live updates merge without duplicates or arrival-order changes', () => {
  const first = { id: 1, color: 'ink' as const, points: [0, 0, 1, 1] };
  const second = { id: 2, color: 'blue' as const, points: [0.5, 0.5] };
  const third = { id: 3, color: 'red' as const, points: [0.6, 0.6] };
  assert.deepEqual(mergeStrokes([third, first], [second, third]), [first, second, third]);
});

test('the drawer sees one stroke whether its draw response or Realtime INSERT arrives first', () => {
  const response = { id: 1, color: 'ink' as const, points: [0, 0, 1, 1] };
  const echo = { ...response, points: [...response.points] };
  assert.deepEqual(mergeStrokes(mergeStrokes([], [response]), [echo]), [response]);
  assert.deepEqual(mergeStrokes(mergeStrokes([], [echo]), [response]), [response]);
});

test('out-of-order saves retire only their own optimistic strokes', () => {
  const first = { localId: 0, drawing: { color: 'ink' as const, points: [0, 0] } };
  const second = { localId: 1, drawing: { color: 'blue' as const, points: [1, 1] } };
  const third = { localId: 2, drawing: { color: 'red' as const, points: [0.5, 0.5] } };
  const pending = settlePendingStroke([first, second, third], second.localId);
  assert.deepEqual(pending, [first, third]);
  assert.deepEqual(settlePendingStroke(pending, first.localId), [third]);
});

test('stroke saves start in drawing order even if a previous save fails', async () => {
  const enqueue = createStrokeSaveQueue();
  const started: number[] = [];
  let rejectFirst!: (reason: Error) => void;
  const unfinished = new Promise<never>((_, reject) => { rejectFirst = reject; });
  const first = enqueue(() => { started.push(1); return unfinished; });
  const second = enqueue(async () => { started.push(2); return 2; });
  const third = enqueue(async () => { started.push(3); return 3; });
  await Promise.resolve();
  assert.deepEqual(started, [1]);
  rejectFirst(new Error('offline'));
  await assert.rejects(first, /offline/);
  assert.deepEqual(await Promise.all([second, third]), [2, 3]);
  assert.deepEqual(started, [1, 2, 3]);
});
