import { defaultTheme } from './default';
import type { ThemeDefinition } from './types';
import { winterTheme } from './winter';

/**
 * Central theme registry.
 *
 * To add a new theme:
 * 1. Create a folder under `src/themes/<your-theme>/` with its CSS, Preview, and optional effects.
 * 2. Import and append the ThemeDefinition to `THEMES` below.
 * No business components (Workspace, ChatView, Composer, SettingsView) need to be modified.
 */
export const THEMES = [defaultTheme, winterTheme] as const;

export type RegisteredTheme = (typeof THEMES)[number];
export type ThemeId = RegisteredTheme['id'];

export const DEFAULT_THEME_ID: ThemeId = defaultTheme.id;

export const THEME_STORAGE_KEY = 'starrychat.theme';
export const LEGACY_SKIN_STORAGE_KEY = 'starrychat.skin';

const themeMap = new Map<string, RegisteredTheme>(THEMES.map((theme) => [theme.id, theme]));

export function isValidThemeId(value: string | null | undefined): value is ThemeId {
  return typeof value === 'string' && themeMap.has(value);
}

export function getTheme(id: string): RegisteredTheme {
  return themeMap.get(id) ?? defaultTheme;
}

export function readThemePreference(): ThemeId {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeId(saved)) return saved;

    // Seamlessly migrate preferences saved under the legacy key.
    const legacy = window.localStorage.getItem(LEGACY_SKIN_STORAGE_KEY);
    if (isValidThemeId(legacy)) return legacy;
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return DEFAULT_THEME_ID;
}

export function writeThemePreference(themeId: ThemeId) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    window.localStorage.removeItem(LEGACY_SKIN_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

export function applyThemeToDocument(theme: ThemeDefinition) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.style.colorScheme = theme.colorScheme;

  const metaThemeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.content = theme.themeColor;
  }
}
