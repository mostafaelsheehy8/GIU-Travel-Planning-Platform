import type { Metadata } from "next";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Pager } from "@/components/admin/pager";
import { PostCardItem } from "@/components/blog/post-card";
import { serverFetch } from "@/lib/api/server";
import { ApiError } from "@/lib/api/errors";
import type { Page } from "@/lib/api/types";
import type { PostCard } from "@/lib/blog/types";
import { BlogHeaderActions } from "./blog-header";

export const metadata: Metadata = {
  title: "Blog",
  description: "Travel stories and tips from our community.",
};

type Search = { q?: string; tag?: string; page?: string };

/**
 * BLG-02 browse, BLG-09 search, tag filter. Dynamic SSR (spec section 9):
 * the search and tag are in the URL, so each result page is rendered on the
 * server and can be shared. Public, so a guest can read it.
 */
export default async function BlogPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100);
  const tag = params.tag?.trim().slice(0, 30);
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (tag) query.set("tag", tag);
  if (params.page) query.set("page", params.page);

  let posts: Page<PostCard> | null = null;
  let failure = "";
  try {
    posts = await serverFetch<Page<PostCard>>(`/api/posts?${query}`, { onUnauthorized: "throw" });
  } catch (err) {
    failure = err instanceof ApiError ? err.message : "We could not load the posts. Please try again.";
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Blog</h1>
        <BlogHeaderActions />
      </div>

      <form method="get" role="search" className="flex gap-2">
        {tag && <input type="hidden" name="tag" value={tag} />}
        <input
          name="q" defaultValue={q} maxLength={100} placeholder="Search by keyword" aria-label="Search posts"
          className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button type="submit">Search</Button>
      </form>

      {tag && (
        <p className="text-sm text-muted-foreground">
          Showing posts tagged <strong>#{tag}</strong>{" "}
          <Link href={q ? `/blog?q=${encodeURIComponent(q)}` : "/blog"} className="underline">clear filter</Link>
        </p>
      )}

      {failure && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{failure}</p>}

      {posts && posts.data.length === 0 && (
        <div className="rounded-xl border py-12 text-center text-sm text-muted-foreground">
          {q ? `No results for “${q}”.` : tag ? `No posts tagged #${tag} yet.` : "No posts yet. Be the first to write one!"}
          {(q || tag) && <div className="mt-3"><Link href="/blog" className={buttonVariants({ variant: "outline", size: "sm" })}>Show all posts</Link></div>}
        </div>
      )}

      {posts?.data.map((post) => <PostCardItem key={post.id} post={post} />)}
      {posts && <Pager page={posts.page} totalPages={posts.totalPages} total={posts.total} params={{ q, tag }} />}
    </div>
  );
}
