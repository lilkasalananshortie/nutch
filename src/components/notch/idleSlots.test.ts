import { describe, expect, it } from "vitest";
import type { LiveActivity } from "../../stores/liveActivity";
import { ALL_IDLE, chooseSlots } from "./idleSlots";

const activity = (priority: number, kind: LiveActivity["kind"] = "timer"): LiveActivity => ({ id: `a${priority}`, kind, title: "Timer", detail: "04:00", priority, createdAt: 0 });

describe("chooseSlots", () => {
  it("shows the idle mark and battery when nothing is happening", () => {
    expect(chooseSlots(null, false, 0)).toEqual({ left: { type: "idle" }, right: { type: "battery" } });
  });
  it("keeps media on the left and moves a timer to a right pill", () => {
    const timer = activity(40);
    expect(chooseSlots(timer, true, 0)).toEqual({ left: { type: "media" }, right: { type: "pill", activity: timer } });
  });
  it("lets an urgent alert take the left slot over media", () => {
    const alert = activity(92, "ai");
    expect(chooseSlots(alert, true, 0)).toEqual({ left: { type: "activity", activity: alert }, right: { type: "battery" } });
  });
  it("treats priority 70 as urgent and 69 as not", () => {
    expect(chooseSlots(activity(70), true, 0).left.type).toBe("activity");
    expect(chooseSlots(activity(69), true, 0).left.type).toBe("media");
  });
  it("shows a non-urgent activity on the left when no media plays", () => {
    expect(chooseSlots(activity(40), false, 0).left.type).toBe("activity");
  });
  it("never puts a media activity in the left label", () => {
    expect(chooseSlots(activity(90, "media"), false, 0).left.type).toBe("idle");
  });
  it("gives running agents the right slot", () => {
    expect(chooseSlots(activity(40), true, 2).right.type).toBe("agents");
  });
  it("respects what the user hid", () => {
    const hidden = { ...ALL_IDLE, media: false, battery: false, focusTimer: false };
    expect(chooseSlots(activity(40), true, 0, hidden)).toEqual({ left: { type: "idle" }, right: { type: "none" } });
    expect(chooseSlots(activity(92, "ai"), true, 0, hidden).left.type).toBe("activity");
    expect(chooseSlots(null, false, 1, hidden).right.type).toBe("agents");
    expect(chooseSlots(null, false, 1, { ...ALL_IDLE, agents: false }).right.type).toBe("battery");
  });
});
