import { lazy } from 'react';
import type { ThemeDefinition } from '../types';
import { WinterThemePreview } from './Preview';
import { resetWinterSnow } from './snowSession';
import './theme.css';

let composerEffectsPromise: Promise<typeof import('./ComposerEffect')> | null = null;
let backdropEffectPromise: Promise<typeof import('./BackdropEffect')> | null = null;

function loadComposerEffects() {
  composerEffectsPromise ??= import('./ComposerEffect');
  return composerEffectsPromise;
}

function loadBackdropEffect() {
  backdropEffectPromise ??= import('./BackdropEffect');
  return backdropEffectPromise;
}

const WinterBackdropEffect = lazy(() =>
  loadBackdropEffect().then((mod) => ({ default: mod.WinterBackdropEffect })),
);

const WinterComposerStageEffect = lazy(() =>
  loadComposerEffects().then((mod) => ({ default: mod.WinterComposerStageEffect })),
);

const WinterComposerSurfaceEffect = lazy(() =>
  loadComposerEffects().then((mod) => ({ default: mod.WinterComposerSurfaceEffect })),
);

export const winterTheme: ThemeDefinition<'winter'> = {
  id: 'winter',
  name: '冬日',
  description: '静谧油画雪地与暖窗小木屋，保留输入框飘雪结霜，左键轻点雪地可弹起晶莹雪花。',
  category: 'seasons',
  colorScheme: 'dark',
  themeColor: '#050506',
  Preview: WinterThemePreview,
  BackdropEffect: WinterBackdropEffect,
  ComposerStageEffect: WinterComposerStageEffect,
  ComposerSurfaceEffect: WinterComposerSurfaceEffect,
  onActivate: resetWinterSnow,
};
