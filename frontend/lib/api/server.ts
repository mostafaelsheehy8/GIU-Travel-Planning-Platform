import "server-only";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { toApiError } from "./errors";
import type { CurrentUser } from "./types";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000";

export interface ServerFetchInit extends Omit<RequestInit, "body"> {
  json?: unknown;
  /**
   * What a 401 does. "refresh" (default) sends the visitor to /auth/refresh,
   * which rotates the cookies and comes back. "throw" lets the page decide.
   */
  onUnauthorized?: "refresh" | "throw";
}

/**
 * For Server Components and route handlers. Calls the backend directly and
 * forwards the visitor's cookies. Not cached unless you pass `next` options,
 * e.g. `{ next: { revalidate: 60 } }` for an ISR page (spec section 9).
 */
export async function serverFetch<T>(
  path: string,
  init: ServerFetchInit = {},
): Promise<T> {
  const { json, onUnauthorized = "refresh", headers: extra, ...rest } = init;
  const cookieHeader = (await cookies()).toString();
  const res = await fetch(`${BACKEND_URL}${path}`, {
    cache: rest.next ? undefined : "no-store",
    ...rest,
    headers: {
      Accept: "application/json",
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...extra,
    },
    body: json !== undefined ? JSON.stringify(json) : undefined,
  });

  if (res.status === 401 && onUnauthorized === "refresh") {
    redirect(`/auth/refresh?next=${encodeURIComponent(await currentPath())}`);
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** The signed-in user, or null for a guest or an expired session. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  if (!jar.has("access_token")) return null;
  try {
    return await serverFetch<CurrentUser>("/api/auth/me", {
      onUnauthorized: "throw",
    });
  } catch {
    return null;
  }
}

/** The path being rendered, set by middleware.ts as `x-pathname`. */
export async function currentPath(): Promise<string> {
  return (await headers()).get("x-pathname") ?? "/";
}
