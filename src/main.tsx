import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AuthProvider } from './auth/AuthContext';
import { requestPersistentStorage } from './db/db';
import { loadSoundPreferences, unlockAudioOnFirstTouch } from './lib/sounds';
import { applySavedScreenshotBlock } from './lib/secureScreen';
import { applyTheme, ThemeProvider } from './theme/theme';
import './index.css';

applyTheme();
unlockAudioOnFirstTouch();
void loadSoundPreferences();
void applySavedScreenshotBlock();
void requestPersistentStorage();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
);
