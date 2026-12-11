import type { LiveActivity } from "../../stores/liveActivity";

// Short-lived alerts (reminders, volume feedback, agent finished) take over the left slot so they get seen.
export const URGENT_PRIORITY = 70;

export type LeftSlot = { type: "activity"; activity: LiveActivity } | { type: "media" } | { type: "idle" };
export type RightSlot = { type: "agents" } | { type: "pill"; activity: LiveActivity } | { type: "battery" } | { type: "none" };

/** What the collapsed bar shows on each side. */
export function chooseSlots(activity: LiveActivity | null, hasMedia: boolean, agentCount: number, minimalIdle: boolean): { left: LeftSlot; right: RightSlot } {
  const other = activity && activity.kind !== "media" ? activity : null;
  const urgent = other && other.priority >= URGENT_PRIORITY ? other : null;
  // Background media keeps the left slot; a running Focus or Timer moves to the right as a small pill.
  const left: LeftSlot = urgent ? { type: "activity", activity: urgent } : hasMedia ? { type: "media" } : other ? { type: "activity", activity: other } : { type: "idle" };
  const pill = !urgent && hasMedia && other ? other : null;
  const right: RightSlot = agentCount > 0 ? { type: "agents" } : pill ? { type: "pill", activity: pill } : minimalIdle ? { type: "none" } : { type: "battery" };
  return { left, right };
}
