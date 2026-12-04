"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CONFIRM_BODY, ConfirmDialog } from "@/components/shared/confirm-dialog";
import { apiFetch } from "@/lib/api/client";
import { refreshPublicItinerary } from "@/lib/itineraries/revalidate";

/**
 * ITN-01 delete, after confirmation (GEN-03). The backend also deletes its
 * days, activities, images and costs; clones other users made stay.
 */
export function DeleteItineraryButton({ id, title, isPublic }: { id: string; title: string; isPublic: boolean }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger="Delete"
      triggerClassName="h-7 px-2.5 text-xs"
      title={`Delete “${title}”?`}
      description={
        <>
          Its days, activities, images and costs are deleted too. This cannot be undone.
          {isPublic && " It also disappears from public search."}
        </>
      }
      confirmLabel="Delete itinerary"
      pendingLabel="Deleting…"
      cancelLabel="Keep it"
      onConfirm={async () => {
        await apiFetch(`/api/itineraries/${id}`, { method: "DELETE", json: CONFIRM_BODY });
        if (isPublic) await refreshPublicItinerary(id);
        toast.success("Itinerary deleted.");
        router.refresh();
      }}
    />
  );
}
