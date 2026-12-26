import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor configuration for MOANA AI Android packaging.
 *
 * Security notes:
 * - Never put GEMINI_API_KEY or any private server secret in this file or in VITE_* variables.
 * - For Android APK builds, set VITE_API_BASE_URL to your hosted HTTPS backend URL before running `npm run build`.
 * - androidScheme "https" matches the backend CORS allowlist entry "https://localhost".
 */
const config: CapacitorConfig = {
  appId: 'com.moana.ai',
  appName: 'MOANA AI',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
