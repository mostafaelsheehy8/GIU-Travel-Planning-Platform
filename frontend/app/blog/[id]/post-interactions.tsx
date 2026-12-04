"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-provider";
import { ReportButton } from "@/components/blog/report-button";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { Role } from "@/lib/api/types";
import type { LikeState } from "@/lib/blog/types";
import { Comments } from "./comments";

/** BLG-06 like, BLG-11 report and BLG-05 comments. Client side: they depend on who is signed in. */
export function PostInteractions({ postId, likeCount, authorId }: { postId: string; likeCount: number; authorId: string | null }) {
  const { user } = useAuth();
  const requireAuth = useRequireAuth();
  const [count, setCount] = useState(likeCount);
  const [liked, setLiked] = useState(false);
  const [pending, setPending] = useState(false);

  async function toggle() {
    setPending(true);
    try {
      const res = await apiFetch<LikeState>(`/api/posts/${postId}/like`, { method: liked ? "DELETE" : "POST" });
      setCount(res.likeCount);
      setLiked(!liked);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) { setLiked(true); toast.info("You already like this post."); }
      else if (err instanceof ApiError && err.status === 404 && liked) setLiked(false);
      else toast.error(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  const isOwn = !!user && user.id === authorId;
  // Likes and reports are for travellers (the API refuses admins and moderators).
  const canInteract = !user || user.role === Role.USER;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-y py-3">
        {canInteract ? (
          <Button variant={liked ? "default" : "outline"} aria-pressed={liked} disabled={pending} onClick={() => requireAuth(toggle)}>
            {liked ? "Liked" : "Like"} · {count}
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">{count} likes</span>
        )}
        {canInteract && !isOwn && <ReportButton type="post" id={postId} />}
      </div>
      <Comments postId={postId} />
    </>
  );
}
