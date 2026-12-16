import { lazy } from 'react';
import type { ThemeDefinition } from '../types';
import { SummerThemePreview } from './Preview';
import { resetSummerFireflies } from './fireflySession';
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

const SummerBackdropEffect = lazy(() =>
  loadBackdropEffect().then((mod) => ({ default: mod.SummerBackdropEffect })),
);

const SummerComposerStageEffect = lazy(() =>
  loadComposerEffects().then((mod) => ({ default: mod.SummerComposerStageEffect })),
);

const SummerComposerSurfaceEffect = lazy(() =>
  loadComposerEffects().then((mod) => ({ default: mod.SummerComposerSurfaceEffect })),
);

export const summerTheme: ThemeDefinition<'summer'> = {
  id: 'summer',
  name: '夏日',
  description:
    '清透仲夏蓝调水湾与暖灯栈屋，输入框上方流萤轻舞驻足，左键轻点静水可荡开涟漪惊起流萤。',
  category: 'seasons',
  colorScheme: 'dark',
  themeColor: '#102233',
  Preview: SummerThemePreview,
  BackdropEffect: SummerBackdropEffect,
  ComposerStageEffect: SummerComposerStageEffect,
  ComposerSurfaceEffect: SummerComposerSurfaceEffect,
  onActivate: resetSummerFireflies,
};
