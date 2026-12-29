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

function load(file: string, theme = resolveTheme()): Record<string, any> {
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
        useState: (value: unknown) => [value, () => {}],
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

test('band watermark is controlled only by its opt-in prop, preserving content and layout', () => {
    for (const watermark of [undefined, false, true]) {
      const band = BandHeader({ title: 'Home', children: 'Search', watermark });
      const marks = band.children.filter((child: any) => child?.type === 'GeckoWatermark');
      assert.equal(marks.length, watermark ? 1 : 0);
      if (watermark) assert.equal(marks[0].props.tintColor, '#202621');
      if (watermark) assert.equal(marks[0].props.variant, undefined);
      assert.equal(band.children.at(-1).children[0], 'Search');
      assert.equal(Object.assign({}, ...band.props.style).overflow, undefined);
    }
});

test('a solid band is followed by a full-bleed body fade behind the content in all four modes', () => {
  for (const direction of ['sage', 'crimson'] as const) {
    for (const dark of [false, true]) {
      const theme = resolveTheme(direction, dark);
      const { BandHeader, Body } = load('Layout', theme);
      for (const overlap of [undefined, 56]) {
        const band = BandHeader({ title: 'Home', overlap });
        const headerStyle = Object.assign({}, ...band.props.style);
        assert.equal(headerStyle.backgroundColor, theme.band);
        assert.equal(headerStyle.paddingBottom, 38 + (overlap ?? 0));
        assert.equal(band.children.length, 5);
        assert.equal(band.children[1], null);

        const header = createElement(BandHeader, { title: 'Home', overlap });
        const content = createElement('Card', { style: { marginTop: -(overlap ?? 0) } });
        const body = Body({ header, pad: 24, children: content });
        const [headerRow, firstContent] = body.children[0].children;
        assert.equal(firstContent, content);
        assert.equal(headerRow.props.style.marginHorizontal, -24);
        assert.equal(headerRow.children[0], header);
        const fade = headerRow.children[1].type();
        assert.equal(fade.props.pointerEvents, 'none');
        assert.equal(fade.props.style.position, 'absolute');
        assert.equal(fade.props.style.top, '100%');
        assert.equal(fade.props.style.left, 0);
        assert.equal(fade.props.style.right, 0);
        const svg = fade.children[0];
        assert.equal(svg.type, 'Svg');
        assert.equal(svg.props.width, '100%');
        assert.equal(svg.props.height, 128);
        const [defs, rect] = svg.children;
        const gradient = defs.children[0];
        assert.deepEqual([gradient.props.x1, gradient.props.y1, gradient.props.x2, gradient.props.y2], ['0', '0', '0', '1']);
        assert.deepEqual(gradient.children.map((stop: any) => [stop.props.offset, stop.props.stopColor]), [['0', theme.band], ['1', theme.bg]]);
        assert.equal(rect.props.fill, `url(#${gradient.props.id})`);
      }
    }
  }
});

test('the body fade is absent with no header or an ordinary search header', () => {
  const { Body } = load('Layout');
  const content = createElement('Card', {});
  const search = createElement('View', {});
  const [emptyRow, emptyBody] = Body({ children: content }).children[0].children;
  assert.equal(emptyRow, null);
  assert.equal(emptyBody, content);
  const [searchRow, searchBody] = Body({ header: search, children: content }).children[0].children;
  assert.equal(searchRow.children[0], search);
  assert.equal(searchRow.children[1], null);
  assert.equal(searchBody, content);
});

test('Home gecko sits lower at 10%, remains in bounds, and clears the overlapping card', () => {
  for (const overlap of [undefined, 56]) {
    const band = BandHeader({ title: 'Home', watermark: 'home', overlap });
    const mark = band.children.find((child: any) => child?.type === 'GeckoWatermark');
    assert.equal(mark.props.variant, 'home');
    assert.equal(mark.props.overlap, overlap);
    const gecko = GeckoWatermark(mark.props).children[0];
    assert.equal(gecko.type, 'GeckoMark');
    const { size, style } = gecko.props;
    assert.equal(style.opacity, 0.1);
    assert.equal(style.position, 'absolute');
    assert.equal(style.tintColor, '#202621');
    // The art is inset 19.5% from the right and 26.4% from the bottom of the square asset.
    assert.ok(style.right + size * 0.195 >= 0, 'lizard is not cut off on the right');
    assert.ok(style.bottom + size * 0.264 >= (overlap ? overlap - 14 : 0), 'lizard is not under the card');
    assert.equal(style.bottom + size * 0.264, overlap ? 44 : 2);
  }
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
