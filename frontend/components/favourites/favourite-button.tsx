"use client";

import { Heart } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { Role } from "@/lib/api/types";
import type { FavouriteType } from "@/lib/favourites/types";
import { cn } from "@/lib/utils";

/**
 * BON-02: save or unsave a hotel or a public itinerary (Member 4).
 *
 * For Member 5's /hotels/[id] and Member 7's /itineraries/[id]:
 *
 *   <FavouriteButton type="hotels" id={hotel.id} />
 *   <FavouriteButton type="itineraries" id={itinerary.id} />
 *
 * A guest is sent to login and back (ACC-10). Admins and moderators have no
 * favourites, so nothing is shown for them. It is a Client Component, so it
 * also works inside an ISR page: it reads the visitor's state in the browser.
 */
export function FavouriteButton({ type, id, className }: { type: FavouriteType; id: string; className?: string }) {
  const { user, loading } = useAuth();
  const requireAuth = useRequireAuth();
  const [saved, setSaved] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const isUser = user?.role === Role.USER;
  const path = `/api/favourites/${type}/${id}`;

  useEffect(() => {
    if (!isUser) return;
    let cancelled = false;
    apiFetch<{ saved: boolean }>(path)
      .then((res) => !cancelled && setSaved(res.saved))
      .catch(() => !cancelled && setSaved(false));
    return () => {
      cancelled = true;
    };
  }, [isUser, path]);

  if (loading || (user && !isUser)) return null;

  async function toggle() {
    const next = !saved;
    setPending(true);
    try {
      await apiFetch(path, { method: next ? "PUT" : "DELETE" });
      setSaved(next);
      toast.success(next ? "Saved to your favourites." : "Removed from your favourites.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  const label = saved ? "Saved" : "Save";
  return (
    <Button
      type="button"
      variant="outline"
      className={className}
      aria-pressed={saved ?? false}
      disabled={pending || (isUser && saved === null)}
      onClick={() => requireAuth(() => void toggle())}
    >
      <Heart aria-hidden className={cn(saved && "fill-current text-red-500")} />
      {label}
    </Button>
  );
}
