import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, type FlatList, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import type { Message } from "@agent-rc/core";
import { TailFollow } from "./conversation-state";

export function useConversationScroll(ready: boolean) {
  const list = useRef<FlatList<Message>>(null);
  const policy = useRef(new TailFollow()).current;
  const [paused, setPaused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const endDrag = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const gesture = useRef(false);
  const initial = useRef(true);
  const reduceMotion = useRef(false);
  const cancel = () => { clearTimeout(timer.current); timer.current = undefined; };
  function follow() {
    if (!ready || !policy.following || policy.interacting || timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = undefined;
      if (!policy.following || policy.interacting) return;
      list.current?.scrollToOffset({ offset: policy.target, animated: !initial.current && !reduceMotion.current });
      initial.current = false;
    }, 100);
  }
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((value) => { reduceMotion.current = value; })
      .catch((error: Error) => console.warn(`Could not read reduced-motion preference: ${error.message}`));
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => { reduceMotion.current = value; });
    return () => { cancel(); clearTimeout(endDrag.current); listener.remove(); };
  }, []);
  useEffect(() => { if (ready) follow(); }, [ready]);
  return {
    list, paused,
    resume() { policy.resume(); setPaused(false); follow(); },
    onContentSizeChange(_width: number, height: number) { policy.content = height; follow(); },
    onLayout(height: number) { policy.viewport = height; follow(); },
    onScroll({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
      policy.content = nativeEvent.contentSize.height;
      policy.viewport = nativeEvent.layoutMeasurement.height;
      policy.scroll(nativeEvent.contentOffset.y);
      setPaused((value) => value === !policy.following ? value : !policy.following);
    },
    onScrollBeginDrag() { clearTimeout(endDrag.current); gesture.current = true; policy.begin(); cancel(); },
    onScrollEndDrag() {
      policy.end(); setPaused(!policy.following); follow();
      endDrag.current = setTimeout(() => { gesture.current = false; }, 150);
    },
    onMomentumScrollBegin() {
      if (gesture.current) { clearTimeout(endDrag.current); policy.interacting = true; cancel(); }
    },
    onMomentumScrollEnd() {
      if (gesture.current) { policy.end(); setPaused(!policy.following); gesture.current = false; follow(); }
    },
  };
}
