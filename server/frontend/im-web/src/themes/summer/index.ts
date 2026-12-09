import type { ThemeDefinition } from '../types';
import { SummerThemePreview } from './Preview';
import './theme.css';

export const summerTheme: ThemeDefinition<'summer'> = {
  id: 'summer',
  name: '夏日',
  description: '清透仲夏海风青蓝与静谧流萤微光氛围。',
  category: 'seasons',
  available: false,
  colorScheme: 'dark',
  themeColor: '#06090c',
  Preview: SummerThemePreview,
};
