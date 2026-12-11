import { describe, expect, it } from "vitest";
import { lineAt, parseLrc } from "./useMediaExtras";

describe("lyrics", () => {
  const lines = parseLrc("[ar:M83]\n[00:12.50] Waiting in a car\n[01:02.00] Waiting for a ride\n[00:20.00]\n");
  it("parses timed lines and skips tags", () => {
    expect(lines.map((line) => line.at)).toEqual([12.5, 20, 62]);
  });
  it("finds the line playing at a time", () => {
    expect(lineAt(lines, 5)).toBe("");
    expect(lineAt(lines, 13)).toBe("Waiting in a car");
    expect(lineAt(lines, 30)).toBe("");
    expect(lineAt(lines, 70)).toBe("Waiting for a ride");
  });
});
