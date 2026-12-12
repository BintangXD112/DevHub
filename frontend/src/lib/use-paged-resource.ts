"use client";

import { useCallback, useRef, useState } from "react";
import type { Paginated } from "@/lib/api/types";
import { useResource } from "@/lib/use-resource";

type Loader<T> = (offset?: string) => Promise<Paginated<T>>;

export function usePagedResource<T extends { id: string }>(load: Loader<T>, fallback: string) {
  const first = useCallback(() => load(), [load]);
  const base = useResource(first, fallback);
  const pending = useRef<Loader<T> | null>(null);
  const [extra, setExtra] = useState<{
    load: Loader<T>;
    items: T[];
    next: string | null;
    loading: boolean;
    error: string;
  }>();
  const current = extra?.load === load ? extra : undefined;
  const next = current ? current.next : base.data?.next_cursor;
  const items = new Map([...(base.data?.items ?? []), ...(current?.items ?? [])].map(item => [item.id, item]));

  async function more() {
    if (!next || pending.current === load) return;
    pending.current = load;
    const batch = { load, items: current?.items ?? [], next, loading: true, error: "" };
    setExtra(batch);
    try {
      const page = await load(next);
      setExtra(previous => previous === batch ? {
        ...batch,
        items: [...batch.items, ...page.items],
        next: page.next_cursor === next ? null : page.next_cursor ?? null,
        loading: false,
      } : previous);
    } catch (cause) {
      setExtra(previous => previous === batch
        ? { ...batch, loading: false, error: cause instanceof Error ? cause.message : fallback }
        : previous);
    } finally {
      if (pending.current === load) pending.current = null;
    }
  }

  async function refresh() {
    setExtra(undefined);
    await base.refresh();
  }

  return {
    ...base, items: [...items.values()], refresh, more,
    hasMore: Boolean(next), loadingMore: current?.loading ?? false, moreError: current?.error ?? "",
  };
}
