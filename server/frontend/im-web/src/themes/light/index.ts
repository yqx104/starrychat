import type { ThemeDefinition } from '../types';
import { LightThemePreview } from './Preview';
import './theme.css';

export const lightTheme: ThemeDefinition<'light'> = {
  id: 'light',
  name: '明亮',
  description: '清爽通透的浅色界面，适合日间高亮度环境下的阅读与办公。',
  category: 'default',
  available: false,
  colorScheme: 'light',
  themeColor: '#f6f6f9',
  Preview: LightThemePreview,
};
