import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PostEditor } from "@/components/blog/post-editor";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import type { PostDetail } from "@/lib/blog/types";

export const metadata: Metadata = { title: "Edit post" };

/** BLG-03 / BLG-07. Dynamic SSR: a draft is visible only to its author, so it is read with the visitor's cookies. */
export default async function EditPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser([Role.USER]);
  let post: PostDetail;
  try {
    post = await serverFetch<PostDetail>(`/api/posts/${id}`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  if (post.author.id !== user.id) redirect("/forbidden");
  return (
    <div className="mx-auto grid max-w-3xl gap-4 py-6">
      <h1 className="text-2xl font-semibold tracking-tight">Edit post</h1>
      <PostEditor post={post} />
    </div>
  );
}
