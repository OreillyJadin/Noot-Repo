import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isConversationCleared } from '../src/chatClear.ts';

const clearedAt = '2026-12-20T12:30:00.000Z';

test('clear hides chats with messages at or before the cutoff, but not after', () => {
  assert.equal(isConversationCleared(clearedAt, '2026-12-20T12:29:59.999Z'), true);
  assert.equal(isConversationCleared(clearedAt, '2026-12-20T06:30:00.000-06:00'), true);
  assert.equal(isConversationCleared(clearedAt, '2026-12-20T12:30:00.001Z'), false);
});

test('empty chats are hidden only when cleared', () => {
  for (const empty of [null, undefined, '']) {
    assert.equal(isConversationCleared(clearedAt, empty), true);
    assert.equal(isConversationCleared(empty, empty), false);
    assert.equal(isConversationCleared(empty, clearedAt), false);
  }
});

test('an invalid timestamp does not hide the chat', () => {
  assert.equal(isConversationCleared('invalid', null), false);
  assert.equal(isConversationCleared('invalid', clearedAt), false);
  assert.equal(isConversationCleared(clearedAt, 'invalid'), false);
});
