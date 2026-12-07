"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

/** `GET /api/countries` (GEN-12). */
export interface Country {
  code: string;
  name: string;
  currency: string;
}

/** `GET /api/cities` (GEN-12). */
export interface City {
  cityId: string;
  name: string;
  countryCode: string;
}

/** `GET /api/currencies` (GEN-12). */
export interface Currency {
  code: string;
}

/**
 * The reference lists never change while the app runs, so each URL is fetched
 * once per page load and shared by every picker. A failed request is dropped
 * from the cache so "Try again" really asks again.
 */
const cache = new Map<string, Promise<unknown>>();

function load<T>(path: string): Promise<T> {
  let request = cache.get(path) as Promise<T> | undefined;
  if (!request) {
    request = apiFetch<T>(path);
    cache.set(path, request);
    request.catch(() => cache.delete(path));
  }
  return request;
}

/** Loads one reference list; `path` null means "not needed yet". */
export function useReferenceList<T>(path: string | null) {
  const [data, setData] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) {
      setData(null);
      setError(null);
      return;
    }
    let live = true;
    setData(null);
    setError(null);
    load<T[]>(path).then(
      (rows) => live && setData(rows),
      (err: unknown) => live && setError(errorMessage(err)),
    );
    return () => {
      live = false;
    };
  }, [path, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, error, loading: path !== null && data === null && error === null, retry };
}

/** "/api/cities" or "/api/cities?countryCode=EG". */
export function citiesPath(countryCode?: string | null): string {
  return countryCode ? `/api/cities?countryCode=${encodeURIComponent(countryCode)}` : "/api/cities";
}
