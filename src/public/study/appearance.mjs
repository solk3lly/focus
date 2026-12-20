// Saved palette identifiers remain compatible with earlier workspaces.
import { getThemeTokens } from './themes.mjs';

const palettes = {
  light: {
    paper: '#f8f7f2',
    surfaceInput: '#fffffd',
    surfaceRaised: '#f0efe7',
    surfaceRaisedStrong: '#e6e6dd',
    surfaceSelected: '#e1ebf2',
    headerSurface: '#fffffd',
    textMain: '#192d40',
    textSubtle: '#52626e',
    line: '#d8dcd9',
    controlBorder: '#85929a',
    accentMain: '#20496b',
    accentHover: '#153651',
    buttonStrongText: '#ffffff',
    textDanger: '#a12634',
    textSuccess: '#29644a',
    textWarning: '#754d25',
  },
  dark: {
    paper: '#161e26',
    surfaceInput: '#1f2b37',
    surfaceRaised: '#263442',
    surfaceRaisedStrong: '#304152',
    surfaceSelected: '#364350',
    headerSurface: '#1f2b37',
    textMain: '#f5f2e9',
    textSubtle: '#b4c1cb',
    line: '#3a4956',
    controlBorder: '#7b8a96',
    accentMain: '#f7cb87',
    accentHover: '#ffdb9e',
    buttonStrongText: '#212932',
    textDanger: '#f3adbe',
    textSuccess: '#add5bf',
    textWarning: '#e6c091',
  },
};

export function getAppearanceTokens(mode = 'light', options = {}) {
  const palette = mode === 'dark' ? palettes.dark : palettes.light;
  const themeId = options && typeof options === 'object' && typeof options.themeId === 'string' && options.themeId.trim()
    ? options.themeId.trim()
    : null;
  const selected = themeId ? getThemeTokens(themeId, mode) : null;
  const active = selected
    ? {
        ...palette,
        paper: selected.paper || palette.paper,
        surfaceInput: selected.surfaceInput || palette.surfaceInput,
        surfaceRaised: selected.surfaceRaised || palette.surfaceRaised,
        surfaceRaisedStrong: selected.surfaceRaisedStrong || palette.surfaceRaisedStrong,
        surfaceSelected: selected.surfaceSelected || palette.surfaceSelected,
        headerSurface: selected.headerSurface || palette.headerSurface,
        textMain: selected.textMain || palette.textMain,
        textSubtle: selected.textSubtle || palette.textSubtle,
        line: selected.line || palette.line,
        controlBorder: selected.controlBorder || palette.controlBorder,
        accentMain: selected.accentMain || palette.accentMain,
        accentHover: selected.accentHover || palette.accentHover,
        buttonStrongText: selected.buttonStrongText || palette.buttonStrongText,
      }
    : palette;
  return {
    ...getThemeTokens(themeId || 'carbon-paper', mode),
    ...active,
    paperStrong: active.surfaceRaised,
    ink900: active.textMain,
    textAccent: active.accentMain,
    buttonQuietText: active.textMain,
    surfaceHighlight: active.surfaceInput,
    surfacePositive: active.surfaceRaised,
    surfaceWarning: active.surfaceRaised,
    surfaceDanger: active.surfaceRaised,
    surfaceShadowInset: 'none',
    lineFaint: active.line,
    focusRing: active.accentMain,
    headerSurfaceAlt: active.headerSurface,
    headerText: active.textMain,
    headerTextSubtle: active.textSubtle,
    headerTextAccent: active.accentMain,
    headerBorder: active.line,
    headerControlSurface: active.surfaceSelected,
    headerControlBorder: active.line,
  };
}
