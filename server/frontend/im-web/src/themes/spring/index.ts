import { lazy } from 'react';
import type { ThemeDefinition } from '../types';
import { SpringThemePreview } from './Preview';
import { resetSpringPetals } from './petalSession';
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

const SpringBackdropEffect = lazy(() =>
  loadBackdropEffect().then((mod) => ({ default: mod.SpringBackdropEffect })),
);

const SpringComposerStageEffect = lazy(() =>
  loadComposerEffects().then((mod) => ({ default: mod.SpringComposerStageEffect })),
);

const SpringComposerSurfaceEffect = lazy(() =>
  loadComposerEffects().then((mod) => ({ default: mod.SpringComposerSurfaceEffect })),
);

export const springTheme: ThemeDefinition<'spring'> = {
  id: 'spring',
  name: '春日',
  description: '明媚晴春樱花与嫩绿草坡，输入框落樱轻栖随风起舞，左键轻点花坡可惊起旋飞樱瓣。',
  category: 'seasons',
  colorScheme: 'light',
  themeColor: '#fdf8f9',
  Preview: SpringThemePreview,
  BackdropEffect: SpringBackdropEffect,
  ComposerStageEffect: SpringComposerStageEffect,
  ComposerSurfaceEffect: SpringComposerSurfaceEffect,
  onActivate: resetSpringPetals,
};
