import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const screen = readFileSync(new URL('../app/chats.tsx', import.meta.url), 'utf8');
const row = readFileSync(new URL('../lib/SwipeableChatRow.tsx', import.meta.url), 'utf8');

test('each chat row can open or clear its own conversation', () => {
  assert.match(screen, /rows\.map\(\(c\)[\s\S]*?<SwipeableChatRow\s+key=\{c\.id\}\s+onPress=\{\(\) => void open\(c\)\}\s+onClear=\{\(\) => void clear\(c\)\}/);
  assert.match(screen, /setRows\(\(current\) => current\.filter\(\(row\) => row\.id !== c\.id\)\);\s+try \{\s+await api\.chat\.clearConversation\(c\.id\)/);
  assert.match(screen, /rows\.length === 0 \? \(\s+<EmptyState/);
});

test('failure restores the conversation and shows an error', () => {
  assert.match(screen, /await api\.chat\.clearConversation\(c\.id\);\s+\} catch \(err\) \{\s+setRows\([^\n]+\[\.\.\.current, c\]/);
  assert.match(screen, /Alert\.alert\('Could not clear chat', errText\(err,/);
});

test('the revealed button and accessibility delete action both clear the row', () => {
  assert.match(row, /accessibilityLabel="Clear conversation"[\s\S]*?onPress=\{onClear\}/);
  assert.match(row, /accessibilityActions=\{\[\{ name: 'delete', label: 'Clear conversation' \}\]\}/);
  assert.match(row, /if \(e\.nativeEvent\.actionName === 'delete'\) onClear\(\)/);
});

test('keyboard focus reveals the clear action on the web', () => {
  assert.match(row, /aria-hidden=\{Platform\.OS === 'web' \? undefined : !open\}/);
  assert.match(row, /tabIndex=\{Platform\.OS === 'web' \|\| open \? 0 : -1\}/);
  assert.match(row, /onFocus=\{Platform\.OS === 'web' \? \(\) => swipe\.snap\(true\) : undefined\}/);
});

test('web tab order reaches the chat row before Clear and blur closes the row', () => {
  assert.match(row, /accessibilityLabel=\{accessibilityLabel\}[\s\S]*?accessibilityLabel="Clear conversation"/);
  assert.match(row, /onBlur=\{Platform\.OS === 'web' \? \(\) => swipe\.snap\(false\) : undefined\}/);
});
