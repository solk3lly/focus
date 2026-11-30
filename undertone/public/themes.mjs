import {readPreference, writePreference} from './player-state.mjs';

const THEME_KEY = 'undertone.theme';
const APPEARANCE_KEY = 'undertone.appearance';
const DARK_QUERY = '(prefers-color-scheme: dark)';

// First-paint theme colors are mirrored in the inline bootstrap in index.html.
export const THEMES = Object.freeze([
  ['ribbon', 'Ribbon', 'hallmark', '#040810', '#faf7f0'],
  ['dawn', 'Dawn', 'hallmark', '#020b0b', '#fbf8f3'],
  ['kiln', 'Kiln', 'hallmark', '#0c0605', '#f8f3e9'],
  ['hedgerow', 'Hedgerow', 'hallmark', '#021007', '#edf6ee'],
  ['linear', 'Linear', 'studio', '#07080a', '#f6f7f9'],
  ['apple', 'Apple', 'studio', '#1b1c1e', '#f3f4f6'],
  ['raycast', 'Raycast', 'studio', '#07080a', '#f4f6f8'],
  ['vercel', 'Vercel', 'studio', '#070708', '#f9f9fa'],
  ['cultured-code', 'Things', 'studio', '#191f25', '#f2f5f8'],
  ['notion', 'Notion', 'studio', '#191817', '#f8f5f1'],
  ['stripe', 'Stripe', 'studio', '#061627', '#f4f8fc'],
  ['framer', 'Framer', 'studio', '#08090b', '#f5f7fa'],
].map(([id, label, group, dark, light]) => Object.freeze({
  id, label, group, themeColor: Object.freeze({dark, light}),
})));

const themesById = new Map(THEMES.map((theme) => [theme.id, theme]));

export function normalizeThemeId(id) {
  return themesById.has(id) ? id : 'ribbon';
}

export function normalizeAppearance(appearance) {
  return appearance === 'dark' || appearance === 'light' ? appearance : 'auto';
}

export function resolveAppearance(appearance, prefersDark = false) {
  const preference = normalizeAppearance(appearance);
  if (preference !== 'auto') return preference;
  return prefersDark ? 'dark' : 'light';
}

export function installThemes({onChange} = {}) {
  let storage = null;
  try {
    storage = globalThis.localStorage ?? null;
  } catch {
    // Accessing localStorage itself can throw in a restricted browsing context.
  }
  const media = window.matchMedia?.(DARK_QUERY);
  const root = document.documentElement;
  const meta = document.querySelector('[data-theme-color]');
  let theme = normalizeThemeId(readPreference(THEME_KEY, null, storage));
  let appearance = normalizeAppearance(readPreference(APPEARANCE_KEY, null, storage));
  let resolvedMode = resolveAppearance(appearance, media?.matches);
  let transitionFrame;
  const read = () => ({theme, appearance, resolvedMode});

  function apply() {
    Object.assign(root.dataset, read());
    if (meta) meta.content = themesById.get(theme).themeColor[resolvedMode];
  }

  function update() {
    if (root.classList) {
      // Interpolating Light and Dark can briefly make text match its background.
      root.classList.add('theme-switching');
      window.cancelAnimationFrame(transitionFrame);
      transitionFrame = window.requestAnimationFrame(() => {
        transitionFrame = window.requestAnimationFrame(() => root.classList.remove('theme-switching'));
      });
    }
    resolvedMode = resolveAppearance(appearance, media?.matches);
    apply();
    onChange?.(read());
  }

  apply();
  media?.addEventListener?.('change', () => {
    if (appearance === 'auto' && resolveAppearance(appearance, media.matches) !== resolvedMode) {
      update();
    }
  });

  return {
    read,
    setTheme(id) {
      const next = normalizeThemeId(id);
      writePreference(THEME_KEY, next, storage);
      if (next === theme) return;
      theme = next;
      update();
    },
    setAppearance(value) {
      const next = normalizeAppearance(value);
      writePreference(APPEARANCE_KEY, next, storage);
      if (next === appearance) return;
      appearance = next;
      update();
    },
  };
}
