import type { SessionSummary } from "@agent-rc/core";

export function projectGroups(sessions: SessionSummary[]) {
  const groups = new Map<string, SessionSummary[]>();
  for (const session of sessions) {
    const values = groups.get(session.name) ?? [];
    values.push(session);
    groups.set(session.name, values);
  }
  return [...groups].sort(([left], [right]) => left.localeCompare(right)).map(([name, values]) => ({
    name, sessions: values.sort((left, right) => left.harness.localeCompare(right.harness) || left.id.localeCompare(right.id)),
  }));
}
