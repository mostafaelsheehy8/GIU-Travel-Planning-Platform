import { Route } from "lucide-react";
import { PostInteractions } from "@/app/blog/[id]/post-interactions";
import { AuthorLink, TagList } from "@/components/blog/post-card";
import { LinkCard } from "@/components/layout/link-card";
import { Badge } from "@/components/ui/badge";
import type { PostDetail } from "@/lib/blog/types";
import { formatDate } from "@/lib/format";

/**
 * BLG-02 one post, read-only, with its likes and comments. Shared by the
 * cached (ISR) post page and by the fallback that shows a hidden post to its
 * author and admins (GEN-10). No hooks, so it works in both.
 */
export function PostView({ post }: { post: PostDetail }) {
  return (
    <article className="mx-auto grid max-w-3xl gap-4 py-6">
      <header className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{post.title}</h1>
        {(post.hidden || post.status === "DRAFT") && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {post.hidden ? (
              <>
                <Badge variant="destructive">Hidden by an admin</Badge>
                Only its author and admins can see it.
              </>
            ) : (
              <>
                <Badge variant="secondary">Draft</Badge>
                Only you can see it until you publish it.
              </>
            )}
          </p>
        )}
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

      {/* Likes and comments only on a public post; the API refuses them otherwise. */}
      {!post.hidden && post.status === "PUBLISHED" && (
        <PostInteractions postId={post.id} likeCount={post.likeCount} authorId={post.author.id} />
      )}
    </article>
  );
}
