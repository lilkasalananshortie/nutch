import type { LiveActivity } from "../../stores/liveActivity";

// Short-lived alerts (reminders, notifications, agent finished) take over the left slot so they get seen.
export const URGENT_PRIORITY = 70;

/** What the user chose to see in the idle bar. */
export interface IdleOptions { media: boolean; agents: boolean; focusTimer: boolean; battery: boolean }
export const ALL_IDLE: IdleOptions = { media: true, agents: true, focusTimer: true, battery: true };

export type LeftSlot = { type: "activity"; activity: LiveActivity } | { type: "media" } | { type: "idle" };
export type RightSlot = { type: "agents" } | { type: "pill"; activity: LiveActivity } | { type: "battery" } | { type: "none" };

/** What the collapsed bar shows on each side. */
export function chooseSlots(activity: LiveActivity | null, hasMedia: boolean, agentCount: number, options: IdleOptions = ALL_IDLE): { left: LeftSlot; right: RightSlot } {
  const hiddenKind = !options.focusTimer && activity && (activity.kind === "focus" || activity.kind === "timer");
  const other = activity && activity.kind !== "media" && !hiddenKind ? activity : null;
  const urgent = other && other.priority >= URGENT_PRIORITY ? other : null;
  const media = hasMedia && options.media;
  // Background media keeps the left slot; a running Focus or Timer moves to the right as a small pill.
  const left: LeftSlot = urgent ? { type: "activity", activity: urgent } : media ? { type: "media" } : other ? { type: "activity", activity: other } : { type: "idle" };
  const pill = !urgent && media && other ? other : null;
  const right: RightSlot = agentCount > 0 && options.agents ? { type: "agents" } : pill ? { type: "pill", activity: pill } : options.battery ? { type: "battery" } : { type: "none" };
  return { left, right };
}
