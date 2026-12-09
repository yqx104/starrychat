import type { ComponentType, LazyExoticComponent, Ref, RefObject } from 'react';
import type { IconName } from '../components/Icon';

export type ThemeColorScheme = 'dark' | 'light';

/** Display-only grouping in Settings; all themes remain peer top-level themes. */
export type ThemeCategory = 'default' | 'seasons';

export type ComposerInteractionKind = 'type' | 'send';

export interface ComposerEffectHandle {
  /** Invoked when the user types or sends a message in the composer. */
  onInteraction?: (kind: ComposerInteractionKind) => void;
}

export interface ComposerEffectProps {
  ref?: Ref<ComposerEffectHandle>;
  /** Reference to the `.composer` container for positioning and physics effects. */
  composerBoxRef: RefObject<HTMLDivElement | null>;
}

export interface ThemeTag {
  label: string;
  icon?: IconName;
  /** Optional BEM modifier suffix (`skin-tag--<variant>`) styled in the theme's CSS. */
  variant?: string;
}

export type ThemeEffectComponent<P> = ComponentType<P> | LazyExoticComponent<ComponentType<P>>;

export interface ThemeDefinition<Id extends string = string> {
  /** Stable identifier persisted in storage and applied to `<html data-theme="...">`. */
  id: Id;
  name: string;
  description: string;
  /** Display category used to group theme cards into rows in Settings. */
  category: ThemeCategory;
  /** Whether the theme is implemented and selectable. Defaults to `true`. */
  available?: boolean;
  /** Color scheme hint for native browser chrome (scrollbars, form controls). */
  colorScheme: ThemeColorScheme;
  /** Browser address / status bar color (`<meta name="theme-color">`). */
  themeColor: string;
  /** Optional badge shown next to the theme name in Settings. */
  tag?: ThemeTag;
  /** Miniature preview rendered inside the theme selector card. */
  Preview: ComponentType;
  /**
   * Optional effect mounted outside `.composer` inside `.composer-stage`
   * (e.g. falling snow, petals, or particle canvases overlapping above the composer).
   */
  ComposerStageEffect?: ThemeEffectComponent<ComposerEffectProps>;
  /**
   * Optional decorative layer mounted inside `.composer` behind the editor
   * (e.g. frost texture, subtle surface sheen).
   */
  ComposerSurfaceEffect?: ThemeEffectComponent<Record<string, never>>;
  /**
   * Optional full-viewport ambient background layer rendered behind the app.
   */
  BackdropEffect?: ThemeEffectComponent<Record<string, never>>;
  /**
   * Optional lifecycle hook called when switching into this theme from another theme.
   */
  onActivate?: () => void;
}
