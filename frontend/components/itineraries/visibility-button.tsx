"use client";

import { Globe, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { refreshPublicItinerary } from "@/lib/itineraries/revalidate";
import type { ItineraryVisibility } from "@/lib/itineraries/types";

/**
 * ITN-20: make an itinerary public (it appears in public search, read-only to
 * others) or private again. Private removes it from public view at once, so
 * the cached public page is dropped too.
 */
export function VisibilityButton({ id, visibility }: { id: string; visibility: ItineraryVisibility }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const makePublic = visibility === "PRIVATE";

  async function toggle() {
    setPending(true);
    try {
      await apiFetch(`/api/itineraries/${id}`, {
        method: "PATCH",
        json: { visibility: makePublic ? "PUBLIC" : "PRIVATE" },
      });
      await refreshPublicItinerary(id);
      toast.success(makePublic ? "It is public now. Others can find and read it." : "It is private now.");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  const Icon = makePublic ? Globe : Lock;
  return (
    <Button variant="outline" size="sm" onClick={() => void toggle()} disabled={pending}>
      {pending ? (
        <Spinner label="Saving…" />
      ) : (
        <>
          <Icon aria-hidden />
          {makePublic ? "Make public" : "Make private"}
        </>
      )}
    </Button>
  );
}
