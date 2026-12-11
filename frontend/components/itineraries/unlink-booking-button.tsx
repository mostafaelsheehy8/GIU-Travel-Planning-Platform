"use client";

import { Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";

/** ITN-27: removes only the link, after confirmation (GEN-03); the booking itself stays. */
export function UnlinkBookingButton({
  itineraryId,
  linkId,
  title,
}: {
  itineraryId: string;
  linkId: string;
  title: string;
}) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <>
          <Unlink aria-hidden />
          <span className="sr-only">Unlink {title}</span>
        </>
      }
      triggerClassName={
        buttonVariants({ variant: "ghost", size: "icon-sm" }) +
        " bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive"
      }
      title={`Unlink “${title}”?`}
      description="It is removed from this itinerary and its budget. The booking itself is not cancelled."
      confirmLabel="Unlink"
      pendingLabel="Unlinking…"
      cancelLabel="Keep it"
      onConfirm={async () => {
        await apiFetch(`/api/itineraries/${itineraryId}/bookings/${linkId}`, {
          method: "DELETE",
        });
        toast.success("Booking unlinked.");
        router.refresh();
      }}
    />
  );
}
