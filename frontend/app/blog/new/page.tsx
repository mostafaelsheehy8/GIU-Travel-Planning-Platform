import type { Metadata } from "next";
import { PostEditor } from "@/components/blog/post-editor";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";

export const metadata: Metadata = { title: "Write a post" };

/** BLG-01. Dynamic SSR + Client form: only signed-in travellers (ACC-10 sends guests to login). */
export default async function NewPostPage() {
  await requireUser([Role.USER]);
  return (
    <div className="mx-auto grid max-w-3xl gap-4 py-6">
      <h1 className="text-2xl font-semibold tracking-tight">Write a post</h1>
      <PostEditor />
    </div>
  );
}
