import type { ThemeDefinition } from '../types';
import { AutumnThemePreview } from './Preview';
import './theme.css';

export const autumnTheme: ThemeDefinition<'autumn'> = {
  id: 'autumn',
  name: '秋日',
  description: '温润金秋琥珀暖调与静谧枫林晚风氛围。',
  category: 'seasons',
  available: false,
  colorScheme: 'dark',
  themeColor: '#0b0806',
  Preview: AutumnThemePreview,
};
