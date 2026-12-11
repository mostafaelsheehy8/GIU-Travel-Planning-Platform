"use server";

import { revalidatePath } from "next/cache";

const ID = /^[a-f0-9]{24}$/i;

/**
 * BLG-04, GEN-10: the post page, the blog list and the author page are cached
 * (ISR, refreshed every 60 s). After an edit, unpublish, delete, image change
 * or admin hide, drop those copies so the change shows at once and hidden or
 * deleted posts stop being public. Called after the API call has succeeded.
 *
 * Anyone can call a server action, so this only drops cached pages; the next
 * visitor gets a fresh copy from the API, which decides what is public.
 */
export async function refreshBlogPost(postId: string, authorId?: string | null): Promise<void> {
  if (!ID.test(postId)) return;
  revalidatePath(`/blog/${postId}`);
  revalidatePath("/blog");
  if (authorId && ID.test(authorId)) revalidatePath(`/authors/${authorId}`);
}
