import { createEffectLoader, lazyEffect } from '../lazyEffect';
import type { ThemeDefinition } from '../types';
import { AutumnThemePreview } from './Preview';
import { resetAutumnLeaves } from './leafSession';
import './theme.css';

const loadComposerEffects = createEffectLoader(() => import('./ComposerEffect'));
const loadBackdropEffect = createEffectLoader(() => import('./BackdropEffect'));

const AutumnBackdropEffect = lazyEffect(() =>
  loadBackdropEffect().then((mod) => mod.AutumnBackdropEffect),
);

const AutumnComposerStageEffect = lazyEffect(() =>
  loadComposerEffects().then((mod) => mod.AutumnComposerStageEffect),
);

const AutumnComposerSurfaceEffect = lazyEffect(() =>
  loadComposerEffects().then((mod) => mod.AutumnComposerSurfaceEffect),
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
