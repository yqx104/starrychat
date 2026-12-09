import type { ThemeDefinition } from '../types';
import { DarkThemePreview } from './Preview';

export const darkTheme: ThemeDefinition<'dark'> = {
  id: 'dark',
  name: '暗色',
  description: '经典曜石黑极简界面，低眩光高对比度，专注高效对话与协作。',
  category: 'default',
  colorScheme: 'dark',
  themeColor: '#050506',
  tag: { label: '默认' },
  Preview: DarkThemePreview,
};
