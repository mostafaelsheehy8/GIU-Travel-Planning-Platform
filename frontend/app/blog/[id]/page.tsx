import type { Metadata } from "next";
import { Route } from "lucide-react";
import { notFound } from "next/navigation";
import { AuthorLink, TagList } from "@/components/blog/post-card";
import { LinkCard } from "@/components/layout/link-card";
import { formatDate } from "@/lib/format";
import { publicFetch } from "@/lib/blog/public";
import type { PostDetail } from "@/lib/blog/types";
import { PostInteractions } from "./post-interactions";

/**
 * BLG-02 one post. ISR (spec section 9): a published post changes rarely, so
 * it is rendered once and refreshed at most every 60 seconds; a new comment or
 * like shows at once because the comments and likes are Client Components that
 * call the API directly. Drafts and hidden posts are not public, so they give
 * 404 here (the author edits them from My posts).
 */
export const revalidate = 60;

/** No post is built ahead of time; each one is rendered on its first visit, then refreshed every 60 s. */
export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ id: string }> };

async function load(id: string) {
  return publicFetch<PostDetail>(`/api/posts/${id}`);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const post = await load(id);
  if (!post) return { title: "Post not found" };
  const description = post.body.replace(/\s+/g, " ").slice(0, 150);
  return {
    title: post.title,
    description,
    openGraph: { title: post.title, description, type: "article", authors: [post.author.name] },
  };
}

export default async function PostPage({ params }: Props) {
  const { id } = await params;
  const post = await load(id);
  if (!post) notFound();

  return (
    <article className="mx-auto grid max-w-3xl gap-4 py-6">
      <header className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{post.title}</h1>
        <p className="text-sm text-muted-foreground">
          <AuthorLink author={post.author} /> · {formatDate(post.publishedAt ?? post.createdAt)}
        </p>
        <TagList tags={post.tags} />
      </header>

      {post.images.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {post.images.map((image) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={image.id} src={image.url} alt={`Photo from “${post.title}”`} loading="lazy" className="aspect-[4/3] w-full rounded-lg object-cover" />
          ))}
        </div>
      )}

      <div className="whitespace-pre-wrap leading-relaxed">{post.body}</div>

      {/* BLG-13: the attached public itinerary; nothing when there is none. */}
      {post.itinerary && (
        <LinkCard
          href={`/itineraries/${post.itinerary.id}`}
          title={post.itinerary.title}
          text={`${(post.itinerary.cities.length ? post.itinerary.cities : post.itinerary.countries).map((c) => c.name).join(", ")} · ${post.itinerary.dayCount} ${post.itinerary.dayCount === 1 ? "day" : "days"}`}
          icon={Route}
        />
      )}

      <PostInteractions postId={post.id} likeCount={post.likeCount} authorId={post.author.id} />
    </article>
  );
}
