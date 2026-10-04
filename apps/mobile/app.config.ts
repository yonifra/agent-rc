import type { ExpoConfig } from "expo/config";

const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || "dd1e6ab4-3cdc-4820-ada5-01c628da75aa";
const versionCode = Number(process.env.ANDROID_VERSION_CODE ?? 1);
if (!Number.isSafeInteger(versionCode) || versionCode < 1 || versionCode > 2_100_000_000) {
  throw new Error("ANDROID_VERSION_CODE must be a positive integer no greater than 2100000000");
}
if (process.env.AGENT_RC_PLAY_RELEASE === "1" && !process.env.ANDROID_VERSION_CODE) {
  throw new Error("Play builds require an explicit, unused ANDROID_VERSION_CODE");
}
const config: ExpoConfig = {
  name: "Agent RC",
  slug: "agent-rc",
  version: "0.2.0",
  icon: "./assets/icon.png",
  scheme: "agentrc",
  platforms: ["android", "ios"],
  userInterfaceStyle: "dark",
  ios: {
    bundleIdentifier: "dev.yonifra.agentrc",
    supportsTablet: true,
    infoPlist: {
      NSLocalNetworkUsageDescription: "Connect to a local development relay.",
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    },
  },
  android: {
    package: "com.yonifra.agentrc", versionCode, softwareKeyboardLayoutMode: "resize",
    ...(process.env.GOOGLE_SERVICES_FILE ? { googleServicesFile: process.env.GOOGLE_SERVICES_FILE } : {}),
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-foreground.png",
      backgroundColor: "#10261c",
    },
  },
  plugins: [
    "./plugins/with-upload-signing.cjs",
    "./plugins/with-local-relay.cjs",
    "expo-dev-client",
    ["expo-camera", { cameraPermission: "Scan a pairing code displayed on your own computer.", recordAudioAndroid: false }],
    "expo-secure-store",
    ["expo-notifications", { icon: "./assets/notification-icon.png", color: "#83e9ac", defaultChannel: "agent-activity-v2" }],
    ["expo-speech-recognition", {
      microphonePermission: "Dictate an editable instruction. Nothing is sent until you press Send.",
      speechRecognitionPermission: "Transcribe speech. Cloud processing is used only with your explicit consent.",
    }],
  ],
  extra: projectId ? { eas: { projectId } } : {},
};
export default config;
