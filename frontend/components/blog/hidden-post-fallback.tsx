"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { LoadingState } from "@/components/shared/feedback";
import { buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import type { PostDetail } from "@/lib/blog/types";
import { PostView } from "./post-view";

/**
 * GEN-10: the cached post page sends no cookies, so a hidden post comes back
 * "not found". The API still lets its author and admins read it (and the
 * author their draft), so a signed-in visitor asks again with their cookies.
 * Anyone else sees the same "not found" message.
 */
export function HiddenPostFallback({ id }: { id: string }) {
  const { user, loading } = useAuth();
  const [result, setResult] = useState<PostDetail | "missing" | null>(null);

  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;
    apiFetch<PostDetail>(`/api/posts/${id}`).then(
      (post) => !cancelled && setResult(post),
      () => !cancelled && setResult("missing"),
    );
    return () => {
      cancelled = true;
    };
  }, [id, user, loading]);

  if (loading || (user && result === null)) {
    return <LoadingState rows={3} label="Loading the post" className="mx-auto max-w-3xl" />;
  }
  if (result && result !== "missing") return <PostView post={result} />;
  return (
    <div className="mx-auto grid max-w-md gap-4 py-6 text-center">
      <h1 className="text-2xl font-semibold">Post not found</h1>
      <p className="text-muted-foreground">It may have been unpublished, hidden or deleted.</p>
      <Link href="/blog" className={buttonVariants({ variant: "outline" })}>
        Browse the blog
      </Link>
    </div>
  );
}
