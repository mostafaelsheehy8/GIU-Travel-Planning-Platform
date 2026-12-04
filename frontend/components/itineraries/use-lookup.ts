"use client";

import { useRef, useState } from "react";
import { apiFetch } from "@/lib/api/client";

/**
 * Runs one of the itinerary lookups (ITN-25 hotels, ITN-26 flights) in the
 * browser. Paging reuses the query of the results on screen, not the form as
 * it is now, so editing a field and then clicking Next never mixes two
 * searches. Only the latest request's answer is kept, so quick clicks cannot
 * finish in the wrong order.
 */
export function useLookup<T>(path: string) {
  const [result, setResult] = useState<T | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const shown = useRef<URLSearchParams | null>(null);
  const latest = useRef(0);

  async function run(query: URLSearchParams) {
    const request = ++latest.current;
    setPending(true);
    setError(null);
    try {
      const answer = await apiFetch<T>(`${path}?${query}`);
      if (request !== latest.current) return;
      shown.current = query;
      setResult(answer);
    } catch (err) {
      if (request !== latest.current) return;
      setError(err);
      setResult(null);
    } finally {
      if (request === latest.current) setPending(false);
    }
  }

  /** A new search from the form, from page 1. */
  const search = (query: URLSearchParams) => run(query);

  /** Another page of the results on screen. */
  function goToPage(page: number) {
    if (!shown.current) return;
    const query = new URLSearchParams(shown.current);
    query.set("page", String(page));
    void run(query);
  }

  return { result, pending, error, search, goToPage };
}
