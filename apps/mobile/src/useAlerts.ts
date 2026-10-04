import { useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import * as Haptics from "expo-haptics";
import * as Notifications from "expo-notifications";
import { ACTIVITY_CHANNEL, activityText, type PhoneState } from "@agent-rc/core";
import { ActivityTracker, type SessionNotice } from "./alert-state";

const activity = new Map<string, { source: string; at: number }>();
const suppressed = new Set<string>();
function duplicate(room: unknown, kind: unknown, source: string) {
  const key = `${room}.${kind}`;
  const previous = activity.get(key);
  const duplicate = previous && previous.source !== source && Date.now() - previous.at < 3000;
  if (!duplicate) activity.set(key, { source, at: Date.now() });
  if (activity.size > 64) activity.delete(activity.keys().next().value!);
  return Boolean(duplicate);
}
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification.request.content.data;
    const hide = AppState.currentState === "active" && data?.source === "relay" && duplicate(data.roomId, data.kind, "relay");
    if (hide) {
      suppressed.add(notification.request.identifier);
      if (suppressed.size > 64) suppressed.delete(suppressed.values().next().value!);
    }
    return { shouldShowBanner: !hide, shouldShowList: !hide, shouldPlaySound: !hide, shouldSetBadge: false };
  },
});
export function useAlerts(error: (message: string) => void) {
  const [permission, setPermission] = useState(false);
  const [notice, setNotice] = useState<SessionNotice>();
  const allowed = useRef(false);
  const report = useRef(error); report.current = error;
  const tracker = useRef(new ActivityTracker()).current;
  const received = useRef(new Set<string>());
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(undefined), 6000);
    return () => clearTimeout(timeout);
  }, [notice]);
  async function haptic(kind: string) {
    await Haptics.notificationAsync(kind === "input" ? Haptics.NotificationFeedbackType.Warning :
      kind === "failure" ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success);
  }
  async function channel() {
    if (Platform.OS === "android") await Notifications.setNotificationChannelAsync(ACTIVITY_CHANNEL, {
      name: "Session activity", importance: Notifications.AndroidImportance.HIGH,
      sound: "default", enableVibrate: true, vibrationPattern: [0, 180, 100, 180],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }
  useEffect(() => {
    channel().then(() => Notifications.getPermissionsAsync()).then((value) => {
      allowed.current = value.granted; setPermission(value.granted);
    }).catch((failure: Error) => report.current(`Notification setup failed: ${failure.message}`));
    const listener = Notifications.addNotificationReceivedListener((notification) => {
      if (AppState.currentState !== "active" || suppressed.has(notification.request.identifier) || received.current.has(notification.request.identifier)) return;
      const data = notification.request.content.data;
      if (data?.source === "relay" && duplicate(data.roomId, data.kind, "relay")) return;
      received.current.add(notification.request.identifier);
      if (received.current.size > 64) received.current.delete(received.current.values().next().value!);
      haptic(String(notification.request.content.data?.kind ?? "complete"))
        .catch((failure: Error) => report.current(`Haptic feedback failed: ${failure.message}`));
    });
    return () => listener.remove();
  }, []);
  function deliver(notices: SessionNotice[]) {
    for (const value of notices) {
      setNotice(value);
      if (duplicate(value.roomId, value.kind, "local")) continue;
      if (allowed.current) {
        Notifications.scheduleNotificationAsync({
          content: { ...activityText(value.kind), sound: "default", data: { ...value, source: "local" } },
          trigger: Platform.OS === "android" ? { channelId: ACTIVITY_CHANNEL } : null,
        }).catch((failure: Error) => report.current(`Notification could not be shown: ${failure.message}`));
      } else if (AppState.currentState === "active") {
        haptic(value.kind).catch((failure: Error) => report.current(`Haptic feedback failed: ${failure.message}`));
      }
    }
  }
  return {
    permission, notice, dismiss: () => setNotice(undefined),
    async enable() {
      await channel();
      const response = await Notifications.requestPermissionsAsync();
      allowed.current = response.granted; setPermission(response.granted);
      if (!response.granted) throw new Error("Notifications are disabled. Allow them in this app's system settings to receive alerts.");
    },
    observe(roomId: string, state: PhoneState) { deliver(tracker.observe(roomId, state)); },
    sent: (room: string, session: string) => tracker.sent(room, session),
    rejected: (room: string, session: string) => tracker.rejected(room, session),
    completed(room: string, session: string) { deliver(tracker.completed(room, session)); },
  };
}
