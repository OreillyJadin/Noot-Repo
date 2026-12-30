import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { resolveTheme } from '@noot/theme';

const createElement = (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children });
const native = {
  View: 'View', Text: 'Text', StatusBar: 'StatusBar',
  Platform: { OS: 'ios' },
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 } },
};

function load(file: string, theme = resolveTheme(), bandLayout?: number[]): Record<string, any> {
  let stateIndex = 0;
  const source = readFileSync(new URL(`../../../packages/ui/src/${file}.tsx`, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (name: string) => {
      if (name === 'react') return {
        createElement,
        forwardRef: (component: unknown) => component,
        isValidElement: (value: unknown) => value !== null && typeof value === 'object' && 'type' in value,
        useId: () => 'fade-id',
        useState: (value: unknown) => {
          if (value !== 0 || !bandLayout) return [value, () => {}];
          const i = stateIndex++ % 2;
          return [bandLayout[i] ?? value, (next: number) => { bandLayout[i] = next; }];
        },
        useRef: (value: unknown) => ({ current: value }),
        useCallback: (callback: unknown) => callback,
      };
      if (name === 'react-native-svg') return { __esModule: true, default: 'Svg', Defs: 'Defs', LinearGradient: 'LinearGradient', Rect: 'Rect', Stop: 'Stop' };
      if (name === 'react-native') return native;
      if (name === 'react-native-keyboard-controller') return { KeyboardAwareScrollView: 'ScrollView' };
      if (name === 'react-native-safe-area-context') return { useSafeAreaInsets: () => ({ top: 24 }) };
      if (name === './ThemeProvider') return { useTheme: () => theme };
      if (name === './textScale') return { useLargeText: () => false, TEXT_CAPS: {} };
      if (name === './responsive') return { useDesktopLayout: () => false };
      if (name === './GeckoWatermark') return { GeckoWatermark: 'GeckoWatermark' };
      if (name === './Gecko') return { GeckoMark: 'GeckoMark' };
      if (name === './Brand') return { WordmarkImage: 'WordmarkImage' };
      if (name === './Icon') return { Ic: 'Ic' };
      if (name === './PullToRefreshIndicator') return { PullToRefreshIndicator: 'PullToRefreshIndicator' };
      if (name === './pullToRefresh') return {};
      if (name === './Button') return { Button: 'Button' };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return exports;
}

const { GeckoWatermark } = load('GeckoWatermark');
const { BandHeader } = load('Layout');
const { EmptyState } = load('EmptyState');

test('watermark is an isolated, clipped, decorative 6% layer with no layout or touch participation', () => {
  for (const centered of [false, true]) {
    const layer = GeckoWatermark({ centered });
    assert.equal(layer.props.pointerEvents, 'none');
    assert.equal(layer.props.accessible, false);
    assert.equal(layer.props.accessibilityElementsHidden, true);
    assert.equal(layer.props.importantForAccessibility, 'no-hide-descendants');
    const style = Object.assign({}, ...layer.props.style.filter(Boolean));
    assert.equal(style.position, 'absolute');
    assert.equal(style.overflow, 'hidden');
    assert.equal(style.top, 0);
    assert.equal(style.bottom, 0);
    assert.equal(style.alignItems, centered ? 'center' : 'flex-end');
    assert.equal(layer.children[0].type, 'GeckoMark');
    assert.equal(layer.children[0].props.style.opacity, 0.06);
  }
});

test('the full-width gradient crosses the header bottom at 40% in all four modes', () => {
  for (const direction of ['sage', 'crimson'] as const) {
    for (const dark of [false, true]) {
      const theme = resolveTheme(direction, dark);
      for (const overlap of [0, 56]) {
        const state: number[] = [];
        const { BandHeader, Body } = load('Layout', theme, state);
        const titleBottom = 73;
        const headerDepth = 38 + overlap;
        const props = { title: 'Home', children: 'Search', overlap };
        const initial = BandHeader(props);
        const headerStyle = Object.assign({}, ...initial.props.style);
        assert.equal(headerStyle.backgroundColor, theme.band);
        assert.equal(headerStyle.paddingBottom, headerDepth);
        assert.equal(initial.children[0].props.style[1].backgroundColor, theme.band);
        assert.equal(initial.children[1], null);
        assert.equal(initial.children.at(-1).children[0], 'Search');
        initial.props.onLayout({ nativeEvent: { layout: { height: titleBottom + headerDepth } } });
        initial.children[3].props.onLayout({ nativeEvent: { layout: { y: 32, height: 41 } } });

        const band = BandHeader(props);
        const layer = band.children[1].type(band.children[1].props);
        assert.equal(layer.props.pointerEvents, 'none');
        assert.deepEqual(Object.assign({}, ...layer.props.style), { position: 'absolute', top: titleBottom, left: 0, right: 0 });
        const svg = layer.children[0];
        assert.equal(svg.props.width, '100%');
        assert.equal(svg.props.height, headerDepth + 64);
        const [defs, rect] = svg.children;
        const gradient = defs.children[0];
        const stops = gradient.children[0];
        const mixedAtBottom = theme.band.replace(/[0-9a-f]{2}/gi, (channel, i) => {
          const start = parseInt(channel, 16);
          const end = parseInt(theme.bg.slice(i, i + 2), 16);
          return Math.round(start + (end - start) * 0.4).toString(16).padStart(2, '0');
        });
        assert.equal(stops[0].props.stopColor, theme.band.toLowerCase());
        assert.equal(stops[8].props.offset, headerDepth / svg.props.height);
        assert.equal(stops[8].props.stopColor, mixedAtBottom);
        assert.equal(stops.at(-1).props.offset, 1);
        assert.equal(stops.at(-1).props.stopColor, theme.bg.toLowerCase());
        assert.equal(rect.props.fill, `url(#${gradient.props.id})`);

        const header = createElement(BandHeader, props);
        const content = createElement('Card', { style: { marginTop: -overlap } });
        const body = Body({ header, pad: 24, children: content });
        const [headerRow, firstContent] = body.children[0].children;
        assert.equal(firstContent, content);
        assert.equal(headerRow.props.style.marginHorizontal, -24);
        assert.deepEqual(headerRow.children, [header]);
        assert.equal(body.children[1].props.style.backgroundColor, theme.band);
      }
    }
  }
});

test('Body does not add a fade with no header or an ordinary search header', () => {
  const { Body } = load('Layout');
  const content = createElement('Card', {});
  const search = createElement('View', {});
  const [emptyRow, emptyBody] = Body({ children: content }).children[0].children;
  assert.equal(emptyRow, null);
  assert.equal(emptyBody, content);
  const [searchRow, searchBody] = Body({ header: search, children: content }).children[0].children;
  assert.deepEqual(searchRow.children, [search]);
  assert.equal(searchBody, content);
});

test('empty-state watermark preserves minimal content and optional actions', () => {
  const empty = EmptyState({ title: 'Nothing here' });
  assert.equal(empty.children[0].type, 'GeckoWatermark');
  assert.equal(empty.children[0].props.centered, true);
  assert.equal(empty.children[2].children[0], 'Nothing here');
  assert.equal(empty.children[3], null);
  assert.equal(empty.children[4], null);
  const onAction = () => {};
  const actionable = EmptyState({ title: 'No sessions', subtitle: 'Try search', actionLabel: 'Search', onAction });
  assert.equal(actionable.children[3].children[0], 'Try search');
  assert.equal(actionable.children[4].children[0].props.onPress, onAction);
});

test('Home shows a compact, accessible wordmark with the right color in each mode', () => {
  for (const direction of ['sage', 'crimson'] as const) {
    for (const dark of [false, true]) {
      const theme = resolveTheme(direction, dark);
      const { BandHeader } = load('Layout', theme);
      const band = BandHeader({ title: 'Home', wordmark: true });
      assert.equal(band.children[1], null);
      assert.equal(band.children[2].props.barStyle, direction === 'sage' ? 'dark-content' : 'light-content');
      const [subtitle, heading] = band.children[3].children[0].children;
      assert.equal(subtitle, null);
      assert.equal(heading.props.accessibilityRole, 'header');
      assert.equal(heading.props.accessibilityLabel, 'Home');
      assert.equal(heading.children[0].type, 'WordmarkImage');
      assert.equal(heading.children[0].props.size, 33);
      assert.equal(heading.children[0].props.color, direction === 'sage' ? '#2D342E' : '#FFFFFF');
    }
  }
});

test('the date gives the wordmark more breathing room without moving other band titles', () => {
  const subtitle = 'Sunday, December 27';
  for (const wordmark of [false, true]) {
    const band = BandHeader({ title: 'Home', subtitle, wordmark });
    const date = band.children[3].children[0].children[0];
    assert.equal(date.children[0], subtitle);
    assert.equal(Object.assign({}, ...date.props.style.filter(Boolean)).marginBottom, wordmark ? 6 : 2);
  }
});
