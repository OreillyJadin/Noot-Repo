import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const screen = (name: string) => readFileSync(new URL(`../app/${name}.tsx`, import.meta.url), 'utf8');

test('auth forms retain keyboard-aware scrolling and first-tap controls with drag dismissal', () => {
  for (const name of ['signin', 'signup', 'forgot_password', 'set_password']) {
    assert.match(screen(name), /<KeyboardAwareScrollView[^>]*keyboardShouldPersistTaps="handled"[^>]*keyboardDismissMode="on-drag"[^>]*bottomOffset=\{24\}/s, name);
  }
});

test('all chat threads dismiss on drag without swallowing send or attachment taps', () => {
  for (const name of ['chat', 'chat_tutor', 'admin_chat']) {
    assert.match(screen(name), /keyboardShouldPersistTaps="handled"\s+keyboardDismissMode="on-drag"/, name);
  }
});

test('booking sheet avoids the keyboard around both search header and scrollable results', () => {
  const source = screen('b3');
  assert.match(source, /<Modal[^>]*>\s*<KeyboardAvoidingView[^>]*behavior="padding">/s);
  assert.match(source, /keyboardShouldPersistTaps=\{keyboardShouldPersistTaps\}\s*keyboardDismissMode="on-drag"/);
  assert.match(source, /contentStyle=\{styles.spotSheetContent\}\s*keyboardShouldPersistTaps="handled"/);
});

test('tutor search wraps sort chips at large text sizes and lets the filter chip grow', () => {
  const source = screen('b1');
  assert.match(source, /large && styles\.sortBarWrap/);
  assert.match(source, /sortBarWrap: \{[^}]*flexWrap: 'wrap'/);
  assert.match(source, /large \? sortChips : \(\s*<ScrollView\s+horizontal[^>]*keyboardShouldPersistTaps="handled"/);
  const filterStyle = source.match(/filterBtn: \{([^}]+)\}/)?.[1] ?? '';
  assert.match(filterStyle, /paddingVertical:/);
  assert.doesNotMatch(filterStyle, /\b(?:height|maxHeight):/);
});

test('browse search leaves room for text after a live font-size change', () => {
  const source = screen('student_home');
  assert.match(source, /const \{ fontScale \} = useWindowDimensions\(\)/);
  assert.match(source, /searchInputMinHeight = Math\.ceil\(SEARCH_FONT_SIZE \* fontScale/);
  assert.match(source, /<TextInput\s+style=\{\[styles\.searchInput, \{[^}]*minHeight: searchInputMinHeight/);
  const fieldStyle = source.match(/searchField: \{([^}]+)\}/)?.[1] ?? '';
  assert.match(fieldStyle, /paddingVertical:/);
  assert.doesNotMatch(fieldStyle, /\b(?:height|maxHeight):/);
});

test('student no-show recap gives the name, course, and time separate space at large text sizes', () => {
  const source = screen('xns');
  assert.match(source, /const StripLayout = who === 'student' \? AdaptiveRow : View/);
  assert.match(source, /<StripLayout[^>]*>[\s\S]*?<Avatar[\s\S]*?\{name\}[\s\S]*?\{sub\}[\s\S]*?\{sessionTime\.time\}[\s\S]*?<\/StripLayout>/);
});

test('student rating keeps the submit action below the outcome controls at large text sizes', () => {
  const source = screen('c2');
  assert.match(source, /const large = useLargeText\(\)/);
  assert.match(source, /const submitAction = \(\s*<ActionBar[^>]*>[\s\S]*?onPress=\{submit\}[\s\S]*?<\/ActionBar>/);
  assert.match(source, /<Body[^>]*>[\s\S]*?<HappenedToggle[^>]*\/>[\s\S]*?<\/Card>\s*\{large \? submitAction : null\}\s*<\/Body>\s*\{large \? null : submitAction\}/);
});
