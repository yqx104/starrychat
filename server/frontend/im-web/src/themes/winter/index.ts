import { lazy } from 'react';
import type { ThemeDefinition } from '../types';
import { WinterThemePreview } from './Preview';
import { resetWinterSnow } from './snowSession';
import './theme.css';

let effectsModulePromise: Promise<typeof import('./ComposerEffect')> | null = null;

function loadEffectsModule() {
  effectsModulePromise ??= import('./ComposerEffect');
  return effectsModulePromise;
}

const WinterComposerStageEffect = lazy(() =>
  loadEffectsModule().then((mod) => ({ default: mod.WinterComposerStageEffect })),
);

const WinterComposerSurfaceEffect = lazy(() =>
  loadEffectsModule().then((mod) => ({ default: mod.WinterComposerSurfaceEffect })),
);

export const winterTheme: ThemeDefinition<'winter'> = {
  id: 'winter',
  name: '冬日限定',
  description: '输入框上方局部星点落雪、边框积雪与冰晶结霜，打字时积雪会随按键轻快弹起。',
  colorScheme: 'dark',
  themeColor: '#050506',
  tag: {
    label: '限定',
    icon: 'snowflake',
    variant: 'winter',
  },
  Preview: WinterThemePreview,
  ComposerStageEffect: WinterComposerStageEffect,
  ComposerSurfaceEffect: WinterComposerSurfaceEffect,
  onActivate: resetWinterSnow,
};
