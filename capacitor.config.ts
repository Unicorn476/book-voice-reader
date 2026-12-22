import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.bookvoice.reader",
  appName: "BookVoice",
  webDir: "out",
  server: {
    url: "https://book-voice-reader.vercel.app",
    androidScheme: "https",
  },
};

export default config;
