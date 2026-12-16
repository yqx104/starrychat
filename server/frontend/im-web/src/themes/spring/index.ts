import { createEffectLoader, lazyEffect } from '../lazyEffect';
import type { ThemeDefinition } from '../types';
import { SpringThemePreview } from './Preview';
import { resetSpringPetals } from './petalSession';
import './theme.css';

const loadComposerEffects = createEffectLoader(() => import('./ComposerEffect'));
const loadBackdropEffect = createEffectLoader(() => import('./BackdropEffect'));

const SpringBackdropEffect = lazyEffect(() =>
  loadBackdropEffect().then((mod) => mod.SpringBackdropEffect),
);

const SpringComposerStageEffect = lazyEffect(() =>
  loadComposerEffects().then((mod) => mod.SpringComposerStageEffect),
);

const SpringComposerSurfaceEffect = lazyEffect(() =>
  loadComposerEffects().then((mod) => mod.SpringComposerSurfaceEffect),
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
