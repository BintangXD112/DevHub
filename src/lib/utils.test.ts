import { describe, expect, it, vi } from "vitest";
import { shortDate, timeAgo } from "./utils";

describe("date presentation helpers", () => {
  it("handles missing or malformed timestamps", () => {
    expect(timeAgo(null)).toBe("No activity yet");
    expect(shortDate("bad date")).toBe("Unknown date");
  });

  it("describes recent timestamps relative to now", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
    expect(timeAgo("2026-12-12T12:00:00Z")).toBe("Yesterday");
    vi.useRealTimers();
  });
});
