import type { ThemeDefinition } from '../types';
import { SpringThemePreview } from './Preview';
import './theme.css';

export const springTheme: ThemeDefinition<'spring'> = {
  id: 'spring',
  name: '春日',
  description: '柔和春樱新芽色调与轻盈微风生机氛围。',
  category: 'seasons',
  available: false,
  colorScheme: 'dark',
  themeColor: '#080a09',
  Preview: SpringThemePreview,
};
