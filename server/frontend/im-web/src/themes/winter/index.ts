import { createEffectLoader, lazyEffect } from '../lazyEffect';
import type { ThemeDefinition } from '../types';
import { WinterThemePreview } from './Preview';
import { resetWinterSnow } from './snowSession';
import './theme.css';

const loadComposerEffects = createEffectLoader(() => import('./ComposerEffect'));
const loadBackdropEffect = createEffectLoader(() => import('./BackdropEffect'));

const WinterBackdropEffect = lazyEffect(() =>
  loadBackdropEffect().then((mod) => mod.WinterBackdropEffect),
);

const WinterComposerStageEffect = lazyEffect(() =>
  loadComposerEffects().then((mod) => mod.WinterComposerStageEffect),
);

const WinterComposerSurfaceEffect = lazyEffect(() =>
  loadComposerEffects().then((mod) => mod.WinterComposerSurfaceEffect),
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
