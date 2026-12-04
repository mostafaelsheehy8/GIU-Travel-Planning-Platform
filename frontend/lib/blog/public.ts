import "server-only";

/**
 * Cached fetch for the public ISR pages (spec section 9). serverFetch reads
 * the visitor's cookies, which makes a page dynamic, so public pages use this
 * cookie-free fetch with `revalidate` instead. Returns null on 404 or when the
 * backend is down; the page decides what to show.
 */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000";

export async function publicFetch<T>(path: string, revalidate = 60): Promise<T | null> {
  try {
    const res = await fetch(`${BACKEND_URL}${path}`, {
      headers: { Accept: "application/json" },
      next: { revalidate },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
