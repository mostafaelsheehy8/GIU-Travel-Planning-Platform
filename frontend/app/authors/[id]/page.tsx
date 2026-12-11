import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pager } from "@/components/admin/pager";
import { PostCardItem } from "@/components/blog/post-card";
import { publicFetch } from "@/lib/blog/public";
import type { AuthorPage } from "@/lib/blog/types";
import { formatDate } from "@/lib/format";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string; ipage?: string }> };

async function load(id: string, page = "1", ipage = "1") {
  const q = new URLSearchParams({ postsPage: String(Number(page) > 0 ? Number(page) : 1), itinerariesPage: String(Number(ipage) > 0 ? Number(ipage) : 1) });
  return publicFetch<AuthorPage>(`/api/authors/${id}?${q}`);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const data = await load(id);
  return data ? { title: `${data.author.name}'s posts`, description: `Travel posts and public itineraries by ${data.author.name}.` } : { title: "Author not found" };
}

/**
 * BLG-12 public author page. The data call is cached for 60 seconds (ISR style,
 * spec section 9) and needs no sign-in. Paging uses the URL, so each page of
 * results is rendered on demand and then served from that cache.
 */
export default async function AuthorPageView({ params, searchParams }: Props) {
  const { id } = await params;
  const { page, ipage } = await searchParams;
  const data = await load(id, page, ipage);
  if (!data) notFound();
  const { author, posts, itineraries } = data;

  return (
    <div className="mx-auto grid max-w-3xl gap-6 py-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{author.name}</h1>
        <p className="text-sm text-muted-foreground">Member since {formatDate(author.joinedAt)}</p>
      </header>

      <section aria-labelledby="posts-h" className="grid gap-3">
        <h2 id="posts-h" className="text-xl font-semibold">Posts</h2>
        {posts.data.length === 0 ? <p className="rounded-xl border py-8 text-center text-sm text-muted-foreground">No published posts yet.</p> : posts.data.map((p) => <PostCardItem key={p.id} post={p} />)}
        <Pager page={posts.page} totalPages={posts.totalPages} total={posts.total} params={{ ipage }} />
      </section>

      <section aria-labelledby="it-h" className="grid gap-3">
        <h2 id="it-h" className="text-xl font-semibold">Public itineraries</h2>
        {itineraries.data.length === 0 ? <p className="rounded-xl border py-8 text-center text-sm text-muted-foreground">No public itineraries yet.</p> : itineraries.data.map((it) => (
          <div key={it.id} className="grid gap-1 rounded-xl border p-4">
            <Link href={`/itineraries/${it.id}`} className="font-medium hover:underline">{it.title}</Link>
            <p className="text-xs text-muted-foreground">
              {it.cities.map((c) => c.name).join(", ") || it.countries.map((c) => c.name).join(", ")} · {it.dayCount} days · starts {formatDate(it.startDate)}
            </p>
          </div>
        ))}
        {/* BLG-12, GEN-05: its own ?ipage=, so the posts keep their page. */}
        <Pager page={itineraries.page} totalPages={itineraries.totalPages} total={itineraries.total} params={{ page }} pageKey="ipage" />
      </section>
    </div>
  );
}
