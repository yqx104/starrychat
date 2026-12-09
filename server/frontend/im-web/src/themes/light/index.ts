import type { ThemeDefinition } from '../types';
import { LightThemePreview } from './Preview';
import './theme.css';

export const lightTheme: ThemeDefinition<'light'> = {
  id: 'light',
  name: '明亮',
  description: '干净清爽的纯白与浅瓷灰界面，适合日间高亮度环境下的专注阅读与协作。',
  category: 'default',
  colorScheme: 'light',
  themeColor: '#fcfcfd',
  Preview: LightThemePreview,
};
