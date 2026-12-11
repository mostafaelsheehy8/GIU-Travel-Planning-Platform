"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { apiFetch } from "@/lib/api/client";
import type { FavouriteType } from "@/lib/favourites/types";

/** BON-02: remove one favourite from the list, after asking (GEN-03). */
export function RemoveFavourite({ type, id, name }: { type: FavouriteType; id: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger="Remove"
      triggerClassName="h-8 text-sm"
      title="Remove from favourites?"
      description={`${name} will be removed from your favourites. You can save it again from its page.`}
      confirmLabel="Remove"
      cancelLabel="Keep it"
      onConfirm={async () => {
        await apiFetch(`/api/favourites/${type}/${id}`, { method: "DELETE" });
        toast.success("Removed from your favourites.");
        router.refresh();
      }}
    />
  );
}
