import { lazy } from 'react';
import type { ThemeDefinition } from '../types';
import { AutumnThemePreview } from './Preview';
import { resetAutumnLeaves } from './leafSession';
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

const AutumnBackdropEffect = lazy(() =>
  loadBackdropEffect().then((mod) => ({ default: mod.AutumnBackdropEffect })),
);

const AutumnComposerStageEffect = lazy(() =>
  loadComposerEffects().then((mod) => ({ default: mod.AutumnComposerStageEffect })),
);

const AutumnComposerSurfaceEffect = lazy(() =>
  loadComposerEffects().then((mod) => ({ default: mod.AutumnComposerSurfaceEffect })),
);

export const autumnTheme: ThemeDefinition<'autumn'> = {
  id: 'autumn',
  name: '秋日',
  description:
    '温润晚秋夕阳枫林与暖炉木屋，输入框枫叶与银杏轻落微积，左键轻点落叶坡可惊起旋飞红叶。',
  category: 'seasons',
  colorScheme: 'dark',
  themeColor: '#1d1410',
  Preview: AutumnThemePreview,
  BackdropEffect: AutumnBackdropEffect,
  ComposerStageEffect: AutumnComposerStageEffect,
  ComposerSurfaceEffect: AutumnComposerSurfaceEffect,
  onActivate: resetAutumnLeaves,
};
