import { createEffectLoader, lazyEffect } from '../lazyEffect';
import type { ThemeDefinition } from '../types';
import { SummerThemePreview } from './Preview';
import { resetSummerFireflies } from './fireflySession';
import './theme.css';

const loadComposerEffects = createEffectLoader(() => import('./ComposerEffect'));
const loadBackdropEffect = createEffectLoader(() => import('./BackdropEffect'));

const SummerBackdropEffect = lazyEffect(() =>
  loadBackdropEffect().then((mod) => mod.SummerBackdropEffect),
);

const SummerComposerStageEffect = lazyEffect(() =>
  loadComposerEffects().then((mod) => mod.SummerComposerStageEffect),
);

const SummerComposerSurfaceEffect = lazyEffect(() =>
  loadComposerEffects().then((mod) => mod.SummerComposerSurfaceEffect),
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
