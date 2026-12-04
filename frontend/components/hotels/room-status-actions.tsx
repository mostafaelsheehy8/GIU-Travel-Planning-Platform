"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { Room } from "@/lib/hotels/types";

/**
 * HTL-06: deactivate, reactivate or delete a room. Deactivating and deleting
 * ask first (GEN-03). The API refuses (409) to deactivate a room with a
 * Confirmed reservation or an unexpired hold from today on, and to delete a
 * room that was ever reserved; its message is shown in the dialog.
 */
export function RoomStatusActions({ hotelId, room }: { hotelId: string; room: Room }) {
  const router = useRouter();
  const [reactivating, setReactivating] = useState(false);
  const path = `/api/hotels/${hotelId}/rooms/${room.id}`;

  async function reactivate() {
    setReactivating(true);
    try {
      await apiFetch(path, { method: "PATCH", json: { isActive: true } });
      toast.success(`Room ${room.name} is active again and can be found in search.`);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setReactivating(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {room.isActive ? (
          <ConfirmDialog
            trigger="Deactivate room"
            title={`Deactivate room ${room.name}?`}
            description="Guests will no longer find it in search or be able to book it. This is refused while it has a confirmed reservation or a reservation waiting for payment from today on. You can reactivate it later."
            confirmLabel="Deactivate"
            cancelLabel="Keep it active"
            onConfirm={async () => {
              await apiFetch(path, { method: "PATCH", json: { isActive: false } });
              toast.success(`Room ${room.name} deactivated.`);
              router.refresh();
            }}
          />
        ) : (
          <Button onClick={() => void reactivate()} disabled={reactivating}>
            {reactivating ? "Reactivating…" : "Reactivate room"}
          </Button>
        )}
        <ConfirmDialog
          trigger="Delete room"
          triggerClassName="bg-transparent text-destructive hover:bg-destructive/10"
          title={`Delete room ${room.name}?`}
          description="This cannot be undone. A room that has ever been reserved cannot be deleted; deactivate it instead."
          confirmLabel="Delete room"
          cancelLabel="Keep it"
          onConfirm={async () => {
            await apiFetch(path, { method: "DELETE" });
            toast.success(`Room ${room.name} deleted.`);
            router.push("/hotel-manage/rooms");
            router.refresh();
          }}
        />
      </div>
    </div>
  );
}
