import type { Paginated } from "@/lib/api/types";

export async function collectPages<T>(loadPage: (offset?: string) => Promise<Paginated<T>>): Promise<T[]> {
  const items: T[] = [];
  let offset: string | undefined;
  do {
    const page = await loadPage(offset);
    items.push(...page.items);
    if (page.next_cursor && Number(page.next_cursor) <= Number(offset ?? 0)) {
      throw new Error("DevHub returned an invalid page offset.");
    }
    offset = page.next_cursor ?? undefined;
  } while (offset);
  return items;
}
