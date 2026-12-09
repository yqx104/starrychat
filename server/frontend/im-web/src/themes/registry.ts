import { autumnTheme } from './autumn';
import { darkTheme } from './dark';
import { lightTheme } from './light';
import { springTheme } from './spring';
import { summerTheme } from './summer';
import type { ThemeCategory, ThemeDefinition } from './types';
import { winterTheme } from './winter';

/**
 * Central theme registry.
 *
 * All themes are peer top-level definitions; `category` only controls
 * how cards are grouped into rows inside Settings.
 *
 * To implement a reserved theme or add a new one:
 * 1. Update or create `src/themes/<your-theme>/` with its CSS, Preview, and optional effects.
 * 2. Set `available: true` (or omit `available`) once implemented, and register in `THEMES`.
 */
export const THEMES = [
  lightTheme,
  darkTheme,
  springTheme,
  summerTheme,
  autumnTheme,
  winterTheme,
] as const;

export type RegisteredTheme = (typeof THEMES)[number];
export type ThemeId = RegisteredTheme['id'];

export interface ThemeCategorySection {
  id: ThemeCategory;
  title: string;
  columns: 2 | 4;
}

export const THEME_CATEGORIES: readonly ThemeCategorySection[] = [
  { id: 'default', title: '默认主题', columns: 2 },
  { id: 'seasons', title: '四季主题', columns: 4 },
];

export const DEFAULT_THEME_ID: ThemeId = darkTheme.id;

export const THEME_STORAGE_KEY = 'starrychat.theme';
export const LEGACY_SKIN_STORAGE_KEY = 'starrychat.skin';
const LEGACY_NONE_THEME_ID = 'none';

const themeMap = new Map<string, RegisteredTheme>(THEMES.map((theme) => [theme.id, theme]));

export function isThemeAvailable(theme: ThemeDefinition): boolean {
  return theme.available !== false;
}

export function isValidThemeId(value: string | null | undefined): value is ThemeId {
  return typeof value === 'string' && themeMap.has(value);
}

export function isSelectableThemeId(value: string | null | undefined): value is ThemeId {
  if (!isValidThemeId(value)) return false;
  const theme = themeMap.get(value);
  return theme !== undefined && isThemeAvailable(theme);
}

function normalizeStoredThemeId(value: string | null | undefined): ThemeId | null {
  if (value === LEGACY_NONE_THEME_ID) return DEFAULT_THEME_ID;
  return isSelectableThemeId(value) ? value : null;
}

export function getTheme(id: string): RegisteredTheme {
  const normalized = normalizeStoredThemeId(id);
  return (normalized ? themeMap.get(normalized) : undefined) ?? darkTheme;
}

export function readThemePreference(): ThemeId {
  try {
    const saved = normalizeStoredThemeId(window.localStorage.getItem(THEME_STORAGE_KEY));
    if (saved) return saved;

    // Seamlessly migrate preferences saved under the legacy key.
    const legacy = normalizeStoredThemeId(window.localStorage.getItem(LEGACY_SKIN_STORAGE_KEY));
    if (legacy) return legacy;
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return DEFAULT_THEME_ID;
}

export function writeThemePreference(themeId: ThemeId) {
  if (!isSelectableThemeId(themeId)) return;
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
