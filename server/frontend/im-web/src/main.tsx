import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { App } from './app/App';
import { applyThemeToDocument, getTheme, readThemePreference } from './themes/registry';

applyThemeToDocument(getTheme(readThemePreference()));

createRoot(document.getElementById('root')!).render(<App />);
