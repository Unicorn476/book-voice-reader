import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.bookvoice.reader",
  appName: "BookVoice",
  webDir: "out",
  server: {
    androidScheme: "https",
  },
};

export default config;
