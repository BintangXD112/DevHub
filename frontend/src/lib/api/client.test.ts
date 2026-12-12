import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./client";

afterEach(() => vi.unstubAllGlobals());

describe("DevHub API contract", () => {
  it("sends activity filters before pagination", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({
      data: [{ id: "1", source: "note", activity_type: "updated", title: "Note edited" }],
      meta: { limit: 1, offset: 1, total: 3 },
    }));
    vi.stubGlobal("fetch", fetch);
    const page = await api.activity({ type: "note", cursor: "1", limit: 1 });
    const url = new URL(fetch.mock.calls[0][0], "https://devhub.example");
    expect(url.pathname).toBe("/api/v1/activity");
    expect(Object.fromEntries(url.searchParams)).toEqual({ limit: "1", offset: "1", kind: "note" });
    expect(page.items[0].kind).toBe("note");
    expect(page.next_cursor).toBe("2");
  });

  it("sends the snippet project ID and tag names on create", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ data: { id: "1" } }, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    await api.createSnippet({ project_id: "project-id", code: "example", tags: [{ id: "1", name: "guide" }] });
    expect(fetch.mock.calls[0][0]).toBe("/api/v1/snippets");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      project_id: "project-id",
      content: "example",
      tags: ["guide"],
    });
  });
});
