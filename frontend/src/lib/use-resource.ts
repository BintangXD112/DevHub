"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function useResource<T>(loader: () => Promise<T>, fallback: string) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const revision = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++revision.current;
    setLoading(true);
    setError("");
    try {
      const value = await loader();
      if (request === revision.current) setData(value);
    } catch (cause) {
      if (request === revision.current) setError(cause instanceof Error ? cause.message : fallback);
    } finally {
      if (request === revision.current) setLoading(false);
    }
  }, [loader, fallback]);
  const invalidate = useCallback(() => { revision.current++; }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => {
      window.clearTimeout(timer);
      invalidate();
    };
  }, [refresh, invalidate]);
  return { data, error, loading, refresh };
}
