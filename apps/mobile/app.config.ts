import type { ExpoConfig } from "expo/config";

const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
const config: ExpoConfig = {
  name: "Agent RC",
  slug: "agent-rc",
  version: "0.1.0",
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
  android: { package: "dev.yonifra.agentrc" },
  plugins: [
    "expo-dev-client",
    ["expo-camera", { cameraPermission: "Scan a pairing code displayed on your own computer.", recordAudioAndroid: false }],
    "expo-secure-store",
    "expo-notifications",
    ["expo-speech-recognition", {
      microphonePermission: "Dictate an editable instruction. Nothing is sent until you press Send.",
      speechRecognitionPermission: "Transcribe speech. Cloud processing is used only with your explicit consent.",
    }],
  ],
  extra: projectId ? { eas: { projectId } } : {},
};
export default config;
