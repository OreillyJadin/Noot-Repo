import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { resolveTheme } from '@noot/theme';
import { MIN_REFRESH_MS, PULL_THRESHOLD, arcDashOffset, pullProgress } from '../../../packages/ui/src/pullToRefresh.ts';

test('pull progress clamps to the drag range and maps to the visible arc length', () => {
  for (const [offset, progress] of [[20, 0], [0, 0], [-PULL_THRESHOLD / 2, 0.5], [-PULL_THRESHOLD, 1], [-100, 1]]) {
    assert.equal(pullProgress(offset!), progress);
    assert.equal(arcDashOffset(progress!, 60), 60 - progress! * 60);
  }
  assert.equal(arcDashOffset(0.75, 60), 15);
});

test('each of the 15 bottom-tab screen components wires a refreshable Body', () => {
  const app = new URL('../app/', import.meta.url);
  let tabScreens = 0;
  for (const name of readdirSync(app).filter((file) => file.endsWith('.tsx'))) {
    const source = ts.createSourceFile(name, readFileSync(new URL(name, app), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const bodies: ts.JsxAttributes[] = [];
    let hasTabBar = false;
    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        if (node.tagName.getText(source) === 'TabBar') hasTabBar = true;
        if (node.tagName.getText(source) === 'Body') bodies.push(node.attributes);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (!hasTabBar) continue;
    tabScreens++;
    const tabBody = bodies.find((body) => body.properties.some((prop) => ts.isJsxAttribute(prop) && prop.name.getText(source) === 'onRefresh'));
    assert.ok(tabBody, name);
    if (tabBody.getText(source).includes('<BandHeader')) {
      assert.match(tabBody.getText(source), /refreshTint=\{t\.onBand\}/, name);
    }
  }
  assert.equal(tabScreens, 15);
});

const layout = ts.transpileModule(readFileSync(new URL('../../../packages/ui/src/Layout.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;

interface Element {
  type: string;
  props: Record<string, any>;
  children: (Element | null)[];
}

function renderBody(platform: string, theme = resolveTheme('sage')) {
  let cursor = 0;
  const state: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const timers: (() => void)[] = [];
  const react = {
    createElement: (type: string, props: Element['props'], ...children: Element['children']) => ({ type, props, children }),
    forwardRef: (component: unknown) => component,
    isValidElement: () => false,
    useCallback: (callback: unknown) => callback,
    useRef: (initial: unknown) => refs[cursor++] ?? (refs[cursor - 1] = { current: initial }),
    useState: (initial: unknown) => {
      const index = cursor++;
      return [state[index] ?? initial, (value: unknown) => { state[index] = value; }];
    },
  };
  const mocks: Record<string, unknown> = {
    react,
    'react-native': { View: 'View', RefreshControl: 'RefreshControl', Platform: { OS: platform }, StyleSheet: { create: (styles: unknown) => styles } },
    'react-native-keyboard-controller': { KeyboardAwareScrollView: 'ScrollView' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 48 }) },
    './ThemeProvider': { useTheme: () => theme },
    './PullToRefreshIndicator': { PullToRefreshIndicator: 'PullToRefreshIndicator' },
    './pullToRefresh': { MIN_REFRESH_MS, pullProgress },
  };
  const exports = {} as { Body: (props: object) => Element };
  runInNewContext(layout, {
    exports,
    require: (name: string) => mocks[name] ?? {},
    setTimeout: (callback: () => void, duration: number) => {
      assert.equal(duration, 550);
      timers.push(callback);
    },
  });
  return {
    timers,
    render: (props: object) => {
      cursor = 0;
      const { children: [scroll, , indicator] } = exports.Body(props);
      return { scroll: scroll!.props, indicator: indicator?.props };
    },
  };
}

test('iOS forwards scroll events and renders a tinted progress ring below the band inset', () => {
  for (const direction of ['sage', 'crimson'] as const) {
    for (const dark of [false, true]) {
      const theme = resolveTheme(direction, dark);
      const { render } = renderBody('ios', theme);
      const event = { nativeEvent: { contentOffset: { y: -PULL_THRESHOLD / 2 } } };
      let forwarded = false;
      const props = {
        header: 'BandHeader',
        onRefresh: () => {},
        refreshTint: theme.onBand,
        onScroll: (received: unknown) => { assert.equal(received, event); forwarded = true; },
      };
      const { scroll } = render(props);
      assert.equal(scroll.refreshControl.props.tintColor, 'transparent');
      assert.equal(scroll.scrollEventThrottle, 16);
      scroll.onScroll(event);
      assert.ok(forwarded);
      assert.equal(render(props).indicator?.progress, 0.5);
      assert.equal(render(props).indicator?.tint, theme.onBand);
      assert.equal(render(props).indicator?.top, 56);
    }
  }
});

test('Android uses a themed native indicator and a Body without refresh has no control', () => {
  const theme = resolveTheme('crimson', true);
  const { render } = renderBody('android', theme);
  const onRefresh = () => {};
  const band = render({ onRefresh, header: 'BandHeader', refreshTint: theme.onBand });
  assert.equal(band.indicator, undefined);
  assert.equal(band.scroll.refreshControl.props.colors[0], theme.onBand);
  assert.equal(band.scroll.refreshControl.props.progressBackgroundColor, theme.band);
  assert.equal(band.scroll.refreshControl.props.progressViewOffset, 48);
  const plain = render({ onRefresh });
  assert.equal(plain.scroll.refreshControl.props.colors[0], theme.accent);
  assert.equal(plain.scroll.refreshControl.props.progressBackgroundColor, theme.surface);
  assert.equal(plain.scroll.refreshControl.props.progressViewOffset, 0);
  assert.equal(render({}).scroll.refreshControl, undefined);
});

test('the spinner waits for the minimum duration and the work, even on failure, without overlapping pulls', async () => {
  const { render, timers } = renderBody('ios');
  let calls = 0;
  const props = { onRefresh: () => { calls++; throw new Error('network failure'); } };
  const failed = render(props).scroll.refreshControl.props.onRefresh();
  await render(props).scroll.refreshControl.props.onRefresh();
  assert.equal(calls, 1);
  assert.equal(render(props).indicator?.refreshing, true);
  assert.equal(timers.length, 1);
  timers.shift()!();
  await failed;
  assert.equal(render(props).indicator?.refreshing, false);

  let finish!: () => void;
  const slow = { onRefresh: () => new Promise<void>((resolve) => { finish = resolve; }) };
  const pending = render(slow).scroll.refreshControl.props.onRefresh();
  timers.shift()!();
  await Promise.resolve();
  assert.equal(render(slow).indicator?.refreshing, true);
  finish();
  await pending;
  assert.equal(render(slow).indicator?.refreshing, false);
});

test('refreshing course suggestions queries the live catalog, clears failed results, and skips empty queries', async () => {
  const source = readFileSync(new URL('../lib/useCourseSuggestions.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  let items: { courseCode: string }[] = [];
  let fail = false;
  const queries: string[] = [];
  const react = {
    useCallback: (callback: unknown) => callback,
    useEffect: () => {},
    useRef: (current: unknown) => ({ current }),
    useState: () => [items, (next: typeof items) => { items = next; }],
  };
  const api = { courses: { search: async (query: string, limit: number) => {
    queries.push(query);
    assert.equal(limit, 5);
    if (fail) throw new Error('catalog unavailable');
    return [{ courseCode: 'MATH 125' }];
  } } };
  const exports = {} as { useCourseSuggestions: (query: string) => { refresh: () => Promise<void> } };
  runInNewContext(compiled, {
    exports,
    require: (name: string) => name === 'react' ? react : { api },
    clearTimeout,
  });
  await exports.useCourseSuggestions(' calc ').refresh();
  assert.equal(items[0]?.courseCode, 'MATH 125');
  await exports.useCourseSuggestions('math 125').refresh();
  assert.equal(items.length, 0, 'completed course code does not suggest itself');
  await exports.useCourseSuggestions('calc').refresh();
  fail = true;
  await exports.useCourseSuggestions('calc').refresh();
  assert.equal(items.length, 0);
  await exports.useCourseSuggestions('').refresh();
  assert.deepEqual(queries, ['calc', 'math 125', 'calc', 'calc']);
});
