import type { ExpoSpeechRecognitionOptions } from "expo-speech-recognition";

export function speechOptions(language: string, onDeviceSupported: boolean, cloudOptIn: boolean): ExpoSpeechRecognitionOptions {
  if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language)) throw new Error("Enter a language code such as en-US");
  if (!onDeviceSupported && !cloudOptIn) throw new Error("On-device speech is unavailable. Use the keyboard or explicitly opt into cloud speech.");
  return {
    lang: language, interimResults: true, continuous: false, maxAlternatives: 1,
    requiresOnDeviceRecognition: !cloudOptIn,
    recordingOptions: { persist: false },
  };
}
export function dictatedDraft(prefix: string, transcript: string, limit: number): string {
  const text = prefix + transcript;
  if (text.length > limit) throw new Error("Dictation reached the draft limit. Stop and edit before continuing.");
  return text;
}
