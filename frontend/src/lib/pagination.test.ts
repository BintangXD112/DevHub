import { describe, expect, it, vi } from "vitest";
import { collectPages } from "./pagination";

describe("collectPages", () => {
  it("collects all 34 entries across provider pages", async () => {
    const fromZero = Array.from({ length: 34 }, (_, index) => index);
    const load = vi.fn(async (offset?: string) => {
      const start = Number(offset ?? 0);
      return { items: fromZero.slice(start, start + 8), next_cursor: start + 8 < 34 ? String(start + 8) : null };
    });
    expect(await collectPages(load)).toEqual(fromZero);
    expect(load.mock.calls.map(([offset]) => offset)).toEqual([undefined, "8", "16", "24", "32"]);
  });

  it("fails rather than looping when the API repeats a page", async () => {
    await expect(collectPages(async () => ({ items: [], next_cursor: "0" }))).rejects.toThrow("invalid page offset");
  });
});
