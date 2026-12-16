import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { EffectBoundary } from './lazyEffect';
import {
  applyThemeToDocument,
  DEFAULT_THEME_ID,
  getTheme,
  isSelectableThemeId,
  readThemePreference,
  THEMES,
  writeThemePreference,
  type RegisteredTheme,
  type ThemeId,
} from './registry';

export interface ThemeContextValue {
  themeId: ThemeId;
  theme: RegisteredTheme;
  themes: readonly RegisteredTheme[];
  setThemeId: (next: ThemeId) => void;
}

const fallbackContext: ThemeContextValue = {
  themeId: DEFAULT_THEME_ID,
  theme: getTheme(DEFAULT_THEME_ID),
  themes: THEMES,
  setThemeId: () => {},
};

const ThemeContext = createContext<ThemeContextValue>(fallbackContext);

export function ThemeProvider({
  children,
  initialThemeId,
}: {
  children: ReactNode;
  initialThemeId?: ThemeId;
}) {
  const [themeId, setThemeIdState] = useState<ThemeId>(() => {
    if (initialThemeId !== undefined) {
      return getTheme(initialThemeId).id;
    }
    return readThemePreference();
  });
  const theme = getTheme(themeId);

  useLayoutEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const setThemeId = useCallback(
    (next: ThemeId) => {
      if (!isSelectableThemeId(next)) return;
      setThemeIdState((prev) => {
        if (next !== prev) {
          getTheme(next).onActivate?.();
        }
        return next;
      });
      if (initialThemeId === undefined) {
        writeThemePreference(next);
      }
    },
    [initialThemeId],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      theme,
      themes: THEMES,
      setThemeId,
    }),
    [themeId, theme, setThemeId],
  );

  const BackdropEffect = theme.BackdropEffect;

  return (
    <ThemeContext.Provider value={value}>
      {BackdropEffect && (
        <EffectBoundary key={theme.id}>
          <BackdropEffect />
        </EffectBoundary>
      )}
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
