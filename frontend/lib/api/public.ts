import "server-only";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000";

/**
 * For public ISR pages (spec section 9): a published blog post, a public
 * author page, a public itinerary. It sends no cookies, so the page stays
 * cacheable and is refreshed at most every `revalidate` seconds; serverFetch
 * reads the visitor's cookies, which makes a page dynamic.
 *
 * Returns null for a 404 or when the backend cannot be reached, so the page
 * can call notFound() or show a message. Other errors (400, 500) also give
 * null; log or handle them in the page if they matter.
 *
 *   export const revalidate = 60;
 *   const post = await publicFetch<PostDetail>(`/api/posts/${id}`);
 *   if (!post) notFound();
 *
 * Anything that depends on who is signed in (likes, edit buttons) goes in a
 * Client Component that calls apiFetch after the page loads.
 */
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
