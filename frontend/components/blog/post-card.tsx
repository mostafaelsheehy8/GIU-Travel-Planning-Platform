import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDate } from "@/lib/format";
import type { PostCard } from "@/lib/blog/types";

export function AuthorLink({ author }: { author: { id: string | null; name: string } }) {
  return author.id ? (
    <Link href={`/authors/${author.id}`} className="hover:underline">{author.name}</Link>
  ) : (
    <span>{author.name}</span>
  );
}

export function TagList({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <Link key={tag} href={`/blog?tag=${encodeURIComponent(tag)}`}>
          <Badge variant="secondary">#{tag}</Badge>
        </Link>
      ))}
    </div>
  );
}

/** BLG-02 / BLG-09: title, author, date, excerpt, tags and counts. */
export function PostCardItem({ post }: { post: PostCard }) {
  return (
    <Card>
      <CardContent className="grid gap-2">
        <h2 className="text-lg font-semibold">
          <Link href={`/blog/${post.id}`} className="hover:underline">{post.title}</Link>
        </h2>
        <p className="text-sm text-muted-foreground">
          <AuthorLink author={post.author} /> · {formatDate(post.publishedAt)} · {post.likeCount} likes · {post.commentCount} comments
        </p>
        <p className="text-sm">{post.excerpt}</p>
        <TagList tags={post.tags} />
      </CardContent>
    </Card>
  );
}
