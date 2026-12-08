import type { ThemeDefinition } from '../types';
import { DefaultThemePreview } from './Preview';

export const defaultTheme: ThemeDefinition<'none'> = {
  id: 'none',
  name: '无皮肤',
  description: '经典曜石黑极简界面，无额外动效装饰，专注高效对话与协作。',
  colorScheme: 'dark',
  themeColor: '#050506',
  tag: { label: '默认' },
  Preview: DefaultThemePreview,
};
