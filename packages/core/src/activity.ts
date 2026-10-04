export const ACTIVITY_CHANNEL = "agent-activity-v2";
export type ActivityKind = "input" | "complete" | "failure";
export function activityText(kind: ActivityKind) {
  return {
    title: "Agent RC",
    body: kind === "input" ? "A session needs your input." : kind === "complete" ? "A session finished." : "A session encountered a problem.",
  };
}
