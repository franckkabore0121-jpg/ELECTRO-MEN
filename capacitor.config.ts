export interface CapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  server?: {
    androidScheme?: string;
    cleartext?: boolean;
    url?: string;
  };
  android?: {
    allowMixedContent?: boolean;
    captureInput?: boolean;
    webContentsDebuggingEnabled?: boolean;
  };
  plugins?: {
    StatusBar?: {
      overlaysWebView?: boolean;
      backgroundColor?: string;
      style?: 'DARK' | 'LIGHT' | 'DEFAULT';
    };
  };
}

const configuredServerUrl = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process?.env?.CAPACITOR_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: 'com.electromen.app',
  appName: 'ELECTRO-MEN',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: true,
    ...(configuredServerUrl ? { url: configuredServerUrl } : {})
  },
  android: {
    allowMixedContent: true,
    captureInput: true,
    webContentsDebuggingEnabled: false
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      backgroundColor: '#FFFFFF',
      style: 'LIGHT'
    }
  }
};

export default config;
