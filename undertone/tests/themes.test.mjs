import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {
  THEMES,
  installThemes,
  normalizeAppearance,
  normalizeThemeId,
  resolveAppearance,
} from '../public/themes.mjs';

function browser(t, {preferences = {}, prefersDark = false, storageBlocked = false} = {}) {
  const dataset = {};
  const meta = {content: '#040810'};
  const media = Object.assign(new EventTarget(), {matches: prefersDark});
  const values = new Map(Object.entries(preferences));
  const globals = {
    document: {
      documentElement: {dataset},
      querySelector: (selector) => selector === '[data-theme-color]' ? meta : null,
    },
    window: {
      matchMedia(query) {
        assert.equal(query, '(prefers-color-scheme: dark)');
        return media;
      },
    },
  };

  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {configurable: true, value});
    t.after(() => previous
      ? Object.defineProperty(globalThis, name, previous)
      : delete globalThis[name]);
  }

  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      if (storageBlocked) throw new DOMException('Blocked', 'SecurityError');
      return {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
      };
    },
  });
  t.after(() => storage
    ? Object.defineProperty(globalThis, 'localStorage', storage)
    : delete globalThis.localStorage);

  return {
    dataset,
    meta,
    values,
    bootstrapContext: {
      ...globals,
      get localStorage() { return globalThis.localStorage; },
    },
    changeSystemAppearance(matches) {
      media.matches = matches;
      media.dispatchEvent(Object.assign(new Event('change'), {matches}));
    },
  };
}

test('installation applies saved palette and appearance before callers read', (t) => {
  const {dataset, meta} = browser(t, {
    preferences: {'undertone.theme': 'dawn', 'undertone.appearance': 'light'},
    prefersDark: true,
  });

  const themes = installThemes();
  assert.deepEqual(themes.read(), {theme: 'dawn', appearance: 'light', resolvedMode: 'light'});
  assert.deepEqual(dataset, themes.read());
  assert.equal(meta.content, '#fbf8f3');
});

test('changing preferences updates the page and persists each dimension independently', (t) => {
  const {dataset, meta, values} = browser(t, {prefersDark: true});
  const changes = [];
  const themes = installThemes({onChange: (state) => changes.push({...state, color: meta.content})});
  assert.deepEqual(themes.read(), {theme: 'ribbon', appearance: 'auto', resolvedMode: 'dark'});

  themes.setTheme('stripe');
  themes.setAppearance('light');

  const expected = {theme: 'stripe', appearance: 'light', resolvedMode: 'light'};
  assert.deepEqual(themes.read(), expected);
  assert.deepEqual(dataset, expected);
  assert.deepEqual(Object.fromEntries(values), {
    'undertone.theme': 'stripe',
    'undertone.appearance': 'light',
  });
  assert.deepEqual(changes, [
    {theme: 'stripe', appearance: 'auto', resolvedMode: 'dark', color: '#061627'},
    {...expected, color: '#f4f8fc'},
  ]);
});

test('system appearance only affects Auto and never overwrites the preference', (t) => {
  const {changeSystemAppearance, dataset, meta, values} = browser(t, {
    preferences: {'undertone.theme': 'notion', 'undertone.appearance': 'auto'},
  });
  const changes = [];
  const themes = installThemes({onChange: (state) => changes.push({...state, color: meta.content})});

  changeSystemAppearance(true);
  assert.deepEqual(dataset, {theme: 'notion', appearance: 'auto', resolvedMode: 'dark'});
  assert.equal(values.get('undertone.appearance'), 'auto');
  themes.setAppearance('dark');
  changeSystemAppearance(false);
  assert.equal(themes.read().resolvedMode, 'dark');
  themes.setAppearance('auto');
  assert.deepEqual(changes, [
    {theme: 'notion', appearance: 'auto', resolvedMode: 'dark', color: '#191817'},
    {theme: 'notion', appearance: 'dark', resolvedMode: 'dark', color: '#191817'},
    {theme: 'notion', appearance: 'auto', resolvedMode: 'light', color: '#f8f5f1'},
  ]);
});

test('invalid preference IDs normalize to Ribbon and Auto', () => {
  assert.equal(normalizeThemeId('cultured-code'), 'cultured-code');
  assert.equal(normalizeThemeId('constructor'), 'ribbon');
  assert.equal(normalizeAppearance('LIGHT'), 'auto');
  assert.equal(resolveAppearance('removed', true), 'dark');
  assert.equal(resolveAppearance('auto', false), 'light');
  assert.equal(resolveAppearance('light', true), 'light');
});

test('blocked storage still lets users switch themes for the session', (t) => {
  const {dataset} = browser(t, {storageBlocked: true});
  const themes = installThemes();
  assert.deepEqual(dataset, {theme: 'ribbon', appearance: 'auto', resolvedMode: 'light'});
  themes.setAppearance('dark');
  themes.setTheme('framer');
  assert.deepEqual(dataset, {theme: 'framer', appearance: 'dark', resolvedMode: 'dark'});
});

// CSS Color 4 §19: OKLCH → OKLab → XYZ D65 → linear sRGB, without gamut mapping.
// https://www.w3.org/TR/css-color-4/#color-conversion-code
const oklch = /oklch\(([\d.]+)% ([\d.]+) ([\d.]+)(?: \/ [\d.]+)?\)/g;
const oklabToLms = [
  [1, 0.3963377773761749, 0.2158037573099136],
  [1, -0.1055613458156586, -0.0638541728258133],
  [1, -0.0894841775298119, -1.2914855480194092],
];
const lmsToXyz = [
  [1.2268798758459243, -0.5578149944602171, 0.2813910456659647],
  [-0.0405757452148008, 1.1122868032803170, -0.0717110580655164],
  [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816],
];
const xyzToLinearSrgb = [
  [12831 / 3959, -329 / 214, -1974 / 3959],
  [-851781 / 878810, 1648619 / 878810, 36519 / 878810],
  [705 / 12673, -2585 / 12673, 705 / 667],
];

function transform(matrix, vector) {
  return matrix.map((row) => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}

function linearSrgb([lightness, chroma, hue]) {
  const radians = hue * Math.PI / 180;
  const lab = [lightness / 100, chroma * Math.cos(radians), chroma * Math.sin(radians)];
  const lms = transform(oklabToLms, lab).map((channel) => channel ** 3);
  return transform(xyzToLinearSrgb, transform(lmsToXyz, lms));
}

// WCAG 2.2 relative luminance and contrast ratio. RGB is already linear.
// https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
function contrast(a, b) {
  const luminance = (color) => transform([[0.2126, 0.7152, 0.0722]], linearSrgb(color))[0];
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test('all 24 palettes meet sRGB gamut and contrast targets on both card-gradient stops', () => {
  const css = readFileSync(new URL('../public/tokens.css', import.meta.url), 'utf8');
  const tokenNames =
    'paper paper-2 paper-3 well ink ink-2 muted rule rule-strong accent accent-hover accent-ink focus error'.split(' ');
  const pairs = [
    ['ink', 'paper-2', 12.6],
    ['ink', 'paper-3', 12.6],
    ['muted', 'paper-2', 5.4],
    ['muted', 'paper-3', 5.4],
    ['accent-ink', 'accent', 5.1],
    ['accent-ink', 'accent-hover', 5.1],
    ['accent', 'paper-2', 3],
    ['accent', 'paper-3', 3],
    ['focus', 'paper-2', 3],
    ['focus', 'paper-3', 3],
    ['error', 'paper-2', 4.5],
    ['error', 'paper-3', 4.5],
  ];
  assert.equal(THEMES.filter(({group}) => group === 'hallmark').length, 4);
  assert.equal(THEMES.filter(({group}) => group === 'studio').length, 8);
  assert.equal(new Set(THEMES.map(({id}) => id)).size, 12);

  for (const {id} of THEMES) {
    const palette = css.match(new RegExp(`\\[data-theme-swatch="${id}"\\]\\s*\\{([^}]+)\\}`))?.[1];
    assert.ok(palette, `${id} palette shared by the app and its swatch`);
    const modes = {light: {}, dark: {}};

    for (const token of tokenNames) {
      const definition = palette.match(new RegExp(`--palette-${token}:\\s*light-dark\\(([^;]+)\\);`))?.[1];
      assert.ok(definition, `${id} ${token} must have colors for both modes`);
      const colors = [...definition.matchAll(oklch)].map((match) => match.slice(1, 4).map(Number));
      assert.equal(colors.length, 2, `${id} ${token} must have exactly two OKLCH colors`);
      [modes.light[token], modes.dark[token]] = colors;
    }

    for (const [mode, colors] of Object.entries(modes)) {
      for (const [foreground, background, minimum] of pairs) {
        const ratio = contrast(colors[foreground], colors[background]);
        assert.ok(ratio >= minimum, `${id}/${mode} ${foreground}/${background}: ${ratio} < ${minimum}`);
      }
    }
  }

  for (const match of css.matchAll(oklch)) {
    for (const channel of linearSrgb(match.slice(1, 4).map(Number))) {
      // Allow only floating point noise (e.g. converting pure white).
      assert.ok(channel >= -1e-7 && channel <= 1 + 1e-7, `${match[0]} is outside sRGB: ${channel}`);
    }
  }
});

test('the inline pre-stylesheet bootstrap agrees with runtime themes and OS appearance', async (t) => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
  const firstStylesheet = head.search(/<link\b[^>]*\brel=["']stylesheet["']/i);
  assert.ok(firstStylesheet >= 0, 'head has a stylesheet');
  const beforeStylesheet = head.slice(0, firstStylesheet);
  assert.match(beforeStylesheet, /<meta\b[^>]*\bname=["']theme-color["'][^>]*\bdata-theme-color\b[^>]*>/i);
  const bootstrap = [...beforeStylesheet.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .find(([, attributes, script]) => !/\bsrc\s*=/.test(attributes) && script.includes('undertone.theme'))?.[2];
  assert.ok(bootstrap, 'theme preferences are applied by an inline script before CSS');

  const cases = [
    ...THEMES.flatMap(({id}) => [
      {id, appearance: 'auto', prefersDark: false},
      {id, appearance: 'auto', prefersDark: true},
    ]),
    {id: 'linear', appearance: 'light', prefersDark: true},
    {id: 'stripe', appearance: 'dark', prefersDark: false},
    {id: 'constructor', appearance: 'removed', prefersDark: false},
    {id: 'dawn', appearance: 'light', prefersDark: true, storageBlocked: true},
  ];

  for (const {id, appearance, prefersDark, storageBlocked} of cases) {
    await t.test(`${id}/${appearance} when system is ${prefersDark ? 'dark' : 'light'}`, (scenario) => {
      const {dataset, meta, bootstrapContext} = browser(scenario, {
        preferences: {'undertone.theme': id, 'undertone.appearance': appearance},
        prefersDark,
        storageBlocked,
      });
      runInNewContext(bootstrap, bootstrapContext);
      const bootstrappedState = {...dataset};
      const bootstrappedColor = meta.content;

      const themes = installThemes();
      assert.deepEqual(bootstrappedState, themes.read());
      assert.equal(bootstrappedColor, meta.content);
    });
  }
});
