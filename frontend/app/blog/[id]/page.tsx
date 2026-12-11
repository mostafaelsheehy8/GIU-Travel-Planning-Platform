import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HiddenPostFallback } from "@/components/blog/hidden-post-fallback";
import { PostView } from "@/components/blog/post-view";
import { publicFetch } from "@/lib/blog/public";
import type { PostDetail } from "@/lib/blog/types";

/**
 * BLG-02 one post. ISR (spec section 9): a published post changes rarely, so
 * it is rendered once and refreshed at most every 60 seconds; a new comment or
 * like shows at once because the comments and likes are Client Components that
 * call the API directly. Drafts and hidden posts are not in the cache;
 * HiddenPostFallback shows them to whoever the API allows (GEN-10).
 */
export const revalidate = 60;

/** No post is built ahead of time; each one is rendered on its first visit, then refreshed every 60 s. */
export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ id: string }> };

const POST_ID = /^[a-f0-9]{24}$/i;

async function load(id: string) {
  return publicFetch<PostDetail>(`/api/posts/${id}`);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const post = await load(id);
  // A hidden post is shown to its author and admins by the client fallback.
  if (!post) return { title: "Post" };
  const description = post.body.replace(/\s+/g, " ").slice(0, 150);
  return {
    title: post.title,
    description,
    openGraph: { title: post.title, description, type: "article", authors: [post.author.name] },
  };
}

export default async function PostPage({ params }: Props) {
  const { id } = await params;
  if (!POST_ID.test(id)) notFound();
  const post = await load(id);
  // Not public: a hidden post (or a draft) may still be readable by its author or an admin (GEN-10).
  if (!post) return <HiddenPostFallback id={id} />;
  return <PostView post={post} />;
}
