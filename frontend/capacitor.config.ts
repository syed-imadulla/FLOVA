import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.flova.app',
  appName: 'FLOVA',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
  },
  plugins: {
    // FLOVA signs in with Google only. Leaving out the other providers keeps the Facebook SDK (and its
    // advertising-ID and ad-tracking permissions) out of the APK; those make Play Protect treat a
    // sideloaded app as riskier, and FLOVA shows no ads.
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false },
    },
  },
};

export default config;
