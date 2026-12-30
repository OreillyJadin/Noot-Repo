import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { computeSwipeOffset, resolveSwipeEnd, shouldCaptureHorizontalSwipe } from '../lib/swipeChatGesture.ts';

const screen = readFileSync(new URL('../app/chats.tsx', import.meta.url), 'utf8');
const row = readFileSync(new URL('../lib/SwipeableChatRow.tsx', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../app/_layout.tsx', import.meta.url), 'utf8');
const postAuth = readFileSync(new URL('../lib/postAuth.ts', import.meta.url), 'utf8');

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

test('horizontal intent grabs early but vertical, diagonal, and closed right swipes pass through', () => {
  assert.equal(shouldCaptureHorizontalSwipe(-5, 3, false), true);
  assert.equal(shouldCaptureHorizontalSwipe(-4, 0, false), false);
  assert.equal(shouldCaptureHorizontalSwipe(-10, 30, false), false);
  assert.equal(shouldCaptureHorizontalSwipe(-10, 10, false), false);
  assert.equal(shouldCaptureHorizontalSwipe(20, 1, false), false);
  assert.equal(shouldCaptureHorizontalSwipe(20, 1, true), true);
  assert.equal(shouldCaptureHorizontalSwipe(-20, 1, true), true);
});

test('the row follows the finger from its live position and clamps at both edges', () => {
  assert.equal(computeSwipeOffset(0, -30, 84, 350), -30);
  assert.equal(computeSwipeOffset(-40, -65, 84, 350), -105);
  assert.equal(computeSwipeOffset(-84, 20, 84, 350), -64);
  assert.equal(computeSwipeOffset(-84, 100, 84, 350), 0);
  assert.equal(computeSwipeOffset(0, -500, 84, 350), -350);
  assert.equal(computeSwipeOffset(0, -500, 84, 50), -50);
  assert.equal(computeSwipeOffset(0, -500, 84, 0), -84);
});

test('slow drags snap according to distance and a short left flick opens', () => {
  assert.equal(resolveSwipeEnd(-20, 0, 84, 350), 'closed');
  assert.equal(resolveSwipeEnd(-40, 0, 84, 350), 'open');
  assert.equal(resolveSwipeEnd(-16, -0.25, 84, 350), 'open');
  assert.equal(resolveSwipeEnd(-15, -0.7, 84, 350), 'closed');
  assert.equal(resolveSwipeEnd(-84, 0, 84, 350), 'open');
  assert.equal(resolveSwipeEnd(-20, 0, 84, 350), 'closed');
  assert.equal(resolveSwipeEnd(-62, 0.25, 84, 350), 'closed');
});

test('first pulls and short fast flicks reveal Clear; only a full swipe clears', () => {
  assert.equal(resolveSwipeEnd(-252, 0, 84, 350), 'clear');
  assert.equal(resolveSwipeEnd(-251, 0, 84, 350), 'open');
  assert.equal(resolveSwipeEnd(-180, 0, 84, 250), 'clear');
  assert.equal(resolveSwipeEnd(-120, -0.6, 84, 350), 'open');
  assert.equal(resolveSwipeEnd(-120, -0.59, 84, 350), 'open');
  assert.equal(resolveSwipeEnd(-117, -0.8, 84, 350), 'open');
  assert.equal(resolveSwipeEnd(-84, -0.8, 84, 0), 'open');
});

test('a rightward flick cancels even beyond the full-swipe clear threshold', () => {
  assert.equal(resolveSwipeEnd(-290, 0.25, 84, 350), 'closed');
  assert.equal(resolveSwipeEnd(-290, 0.24, 84, 350), 'clear');
});

test('the open row closes to the right without scrolling the page or popping the stack', () => {
  assert.equal(shouldCaptureHorizontalSwipe(60, 15, true), true);
  assert.equal(resolveSwipeEnd(computeSwipeOffset(-84, 60, 84, 350), 0, 84, 350), 'closed');
  assert.match(screen, /directionalLockEnabled\s+scrollEnabled=\{swipingRowId === null\}/);
  assert.match(screen, /if \(activeSwipeRow\.current === null\) setOpenRowId\(null\)/);
  assert.match(layout, /<Stack.Screen name="chats" options=\{\{ animation: 'none', gestureEnabled: false \}\}/);
});

test('the common post-auth route clears the auth stack only after a successful lookup', () => {
  assert.match(postAuth, /if \(route\.kind === 'unavailable'\) return [^\n]+\n  if \(router\.canDismiss\(\)\) router\.dismissAll\(\);[\s\S]*?router\.replace\(route\.route\);/);
});
