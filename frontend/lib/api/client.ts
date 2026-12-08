"use client";

import { toApiError } from "./errors";

/**
 * For Client Components. Calls the backend through the `/api` rewrite with
 * the auth cookies. On a 401 it rotates the cookies once with
 * `POST /api/auth/refresh` and retries. Throws ApiError on any failure.
 *
 *   const flights = await apiFetch<FlightsPage>("/api/flights/search?from=CAI");
 *   await apiFetch("/api/posts", { method: "POST", json: { title, body } });
 */
export interface ApiFetchInit extends Omit<RequestInit, "body"> {
  /** Sent as JSON. Use `body` instead for FormData (uploads). */
  json?: unknown;
  body?: BodyInit;
}

let refreshing: Promise<boolean> | null = null;

/**
 * One refresh at a time, shared by every request that got a 401 and by the
 * /auth/refresh page. Two refreshes at once would race: the refresh cookie
 * rotates, so the second one fails.
 */
export function refreshOnce(): Promise<boolean> {
  refreshing ??= fetch("/api/auth/refresh", {
    method: "POST",
    credentials: "include",
  })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function apiFetch<T = void>(
  path: string,
  init: ApiFetchInit = {},
): Promise<T> {
  const { json, headers, ...rest } = init;
  const request = (): Promise<Response> =>
    fetch(path, {
      ...rest,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });

  let res = await request();
  const isAuthRoute = path.startsWith("/api/auth/");
  if (res.status === 401 && !isAuthRoute && (await refreshOnce())) {
    res = await request();
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  const type = res.headers.get("content-type") ?? "";
  return (type.includes("application/json") ? res.json() : res.blob()) as Promise<T>;
}
