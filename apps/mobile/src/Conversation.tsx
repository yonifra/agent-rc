import { cloneElement, isValidElement, memo, type ReactNode, useMemo } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { Renderer, useMarkdown } from "react-native-marked";
import type { Message } from "@agent-rc/core";
import { colors, markdownStyles, styles, userMarkdownStyles } from "./ui";

class SafeMarkdownRenderer extends Renderer {
  image(): ReactNode { return null; }
}
function ChatMarkdown({ value, user }: { value: string; user: boolean }) {
  const { width } = useWindowDimensions();
  // The library's shared renderer increments keys on every parse, remounting streamed text.
  const renderer = useMemo(() => new SafeMarkdownRenderer(), [value, width]);
  const elements = useMarkdown(value, { colorScheme: "dark", renderer, styles: user ? userMarkdownStyles : markdownStyles });
  return <View>{elements.map((element, index) => isValidElement(element) ? cloneElement(element, { key: index }) : element)}</View>;
}
export const MessageRow = memo(function MessageRow({ message }: { message: Message }) {
  const user = message.role === "user";
  const agent = message.role === "assistant";
  const role = user ? "$ YOU" : agent ? "> AGENT" : message.role === "error" ? "! ERROR" : "# ACTIVITY";
  const color = user ? colors.accent : agent ? colors.agent : message.role === "error" ? colors.danger : colors.muted;
  return <View style={[styles.message, user ? styles.userMessage : agent ? styles.agentMessage :
    message.role === "error" ? styles.errorMessage : styles.activityMessage]}>
    <View style={styles.between}>
      <Text style={[styles.messageRole, { color }]}>{role}</Text>
      <Text style={styles.small}>{new Date(message.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>
    </View>
    {message.role === "error" || message.role === "activity"
      ? <Text selectable style={[styles.terminalLine, { color }]}>{message.text}</Text>
      : <ChatMarkdown value={message.text} user={user} />}
  </View>;
}, (left, right) => left.message.id === right.message.id && left.message.role === right.message.role &&
  left.message.text === right.message.text && left.message.at === right.message.at);
