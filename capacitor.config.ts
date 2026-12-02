import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.alcancia.ahorros',
  appName: 'Alcancía',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    // captureInput NO se activa: usa una conexión de teclado alternativa que desactiva
    // la mayúscula automática y el autocorrector / sugerencias del teclado del teléfono.
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    LocalNotifications: {
      // Ícono blanco de la barra de estado (res/drawable/ic_stat_alcancia.xml) y color de acento.
      smallIcon: 'ic_stat_alcancia',
      iconColor: '#1F8A5B',
    },
  },
};

export default config;
