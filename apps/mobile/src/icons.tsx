import Svg, { Circle, Path, Rect } from "react-native-svg";

const paths = {
  send: "M12 20V4m-7 7 7-7 7 7",
  microphone: "M8 4a4 4 0 0 1 8 0v7a4 4 0 0 1-8 0V4m-3 7a7 7 0 0 0 14 0M12 18v4m-4 0h8",
  stop: "M6 6h12v12H6z",
  settings: "M4 7h9m4 0h3M4 17h3m4 0h9M13 4v6M7 14v6",
  back: "m14 5-7 7 7 7",
  down: "M12 4v16m-7-7 7 7 7-7",
  close: "m6 6 12 12M6 18 18 6",
  check: "m5 12 4 4L19 6",
  plus: "M12 5v14M5 12h14",
  refresh: "M20 7v5h-5m5-1a8 8 0 1 0-2 7",
  computer: "M3 4h18v13H3zM8 21h8m-4-4v4",
  folder: "M3 6h7l2 3h9v11H3V6z",
  sessions: "m12 3 9 5-9 5-9-5 9-5M3 12l9 5 9-5M3 16l9 5 9-5",
  terminal: "m5 7 5 5-5 5m8 0h6",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
  bellOff: "m3 3 18 18M6 8c0 6-3 7-3 9h13M9 3a6 6 0 0 1 9 5v4M10 21h4",
  shield: "m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3z",
  shieldCheck: "m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3zm-4 9 3 3 5-6",
  trash: "M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  info: "M12 10v7m0-11v1",
  qr: "M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h3v3h3v3h-6v-3m6-6v1",
  globe: "M3 12h18M12 3c6 5 6 13 0 18-6-5-6-13 0-18",
  keyboard: "M3 5h18v13H3zM6 9h1m3 0h1m3 0h1m3 0h0M6 12h1m3 0h1m3 0h1m3 0h0M8 15h8",
} as const;
export type IconName = keyof typeof paths;
export function Icon({ name, color, size = 22 }: { name: IconName; color: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color}
    strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
    {(name === "info" || name === "globe") && <Circle cx={12} cy={12} r={9} />}
    {name === "stop" ? <Rect x={6} y={6} width={12} height={12} rx={2} fill={color} stroke="none" />
      : <Path d={paths[name]} />}
  </Svg>;
}
