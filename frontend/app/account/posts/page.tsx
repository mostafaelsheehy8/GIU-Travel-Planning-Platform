import type { Metadata } from "next";
import Link from "next/link";
import { Pager } from "@/components/admin/pager";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import type { PostSummary } from "@/lib/blog/types";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "My posts" };

/** BLG-03 / BLG-07: my drafts and published posts. Dynamic SSR (the account layout already checks the sign-in). */
export default async function MyPostsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page } = await searchParams;
  const posts = await serverFetch<Page<PostSummary>>(`/api/posts/mine?page=${Number(page) > 0 ? Number(page) : 1}`);
  return (
    <div className="mx-auto grid max-w-3xl gap-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">My posts</h1>
        <Link href="/blog/new" className={buttonVariants()}>Write a post</Link>
      </div>

      {posts.data.length === 0 ? (
        <div className="rounded-xl border py-12 text-center text-sm text-muted-foreground">
          You have not written anything yet.
          <div className="mt-3"><Link href="/blog/new" className={buttonVariants({ variant: "outline", size: "sm" })}>Write your first post</Link></div>
        </div>
      ) : (
        <ul className="grid gap-3">
          {posts.data.map((post) => (
            <li key={post.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
              <div className="grid gap-1">
                <span className="font-medium">{post.title}</span>
                <span className="text-xs text-muted-foreground">
                  {post.status === "PUBLISHED" && post.publishedAt ? `Published ${formatDate(post.publishedAt)}` : `Created ${formatDate(post.createdAt)}`} · {post.likeCount} likes · {post.commentCount} comments
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={post.status === "PUBLISHED" ? "default" : "secondary"}>{post.status === "PUBLISHED" ? "Published" : "Draft"}</Badge>
                {post.hidden && <Badge variant="destructive">Hidden by admin</Badge>}
                {post.status === "PUBLISHED" && <Link href={`/blog/${post.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>View</Link>}
                <Link href={`/blog/${post.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>Edit</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager page={posts.page} totalPages={posts.totalPages} total={posts.total} params={{}} />
    </div>
  );
}
