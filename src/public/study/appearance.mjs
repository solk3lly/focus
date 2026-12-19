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

export function getAppearanceTokens(mode = 'light') {
  const palette = mode === 'dark' ? palettes.dark : palettes.light;
  return {
    ...getThemeTokens('carbon-paper', mode),
    ...palette,
    paperStrong: palette.surfaceRaised,
    ink900: palette.textMain,
    textAccent: palette.accentMain,
    buttonQuietText: palette.textMain,
    surfaceHighlight: palette.surfaceInput,
    surfacePositive: palette.surfaceRaised,
    surfaceWarning: palette.surfaceRaised,
    surfaceDanger: palette.surfaceRaised,
    surfaceShadowInset: 'none',
    lineFaint: palette.line,
    focusRing: palette.accentMain,
    headerSurfaceAlt: palette.headerSurface,
    headerText: palette.textMain,
    headerTextSubtle: palette.textSubtle,
    headerTextAccent: palette.accentMain,
    headerBorder: palette.line,
    headerControlSurface: palette.surfaceSelected,
    headerControlBorder: palette.line,
  };
}
