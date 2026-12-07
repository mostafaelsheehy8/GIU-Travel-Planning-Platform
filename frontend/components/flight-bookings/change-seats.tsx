"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Armchair } from "lucide-react";
import { toast } from "sonner";
import { SeatMap } from "@/components/flights/seat-map";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ErrorState } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import type { BookingPassenger } from "@/lib/flight-bookings/types";
import type { SeatSelection } from "@/lib/flights/seats";

/**
 * FLT-28 (bonus): choose or change the seats of one confirmed leg with
 * Member 2's SeatMap, saved with `PATCH /api/flight-bookings/:id/seat`.
 * The map numbers seats by passenger position; only adults and children
 * have seats, so position i is the i-th seated passenger of the booking.
 */
export function ChangeSeats({
  legId,
  flightId,
  cabinId,
  passengers,
  assignments,
}: {
  legId: string;
  flightId: string;
  cabinId: string;
  passengers: BookingPassenger[];
  assignments: { passengerId: string; seat: string }[];
}) {
  const router = useRouter();
  const seated = passengers.filter((p) => p.type !== "infant");
  const current: SeatSelection[] = seated.flatMap((p, i) => {
    const seat = assignments.find((a) => a.passengerId === p._id)?.seat;
    return seat ? [{ passenger: i, seat }] : [];
  });

  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<SeatSelection[]>(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const unchanged =
    selected.length === current.length &&
    selected.every((s) => current.some((c) => c.passenger === s.passenger && c.seat === s.seat));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/flight-bookings/${legId}/seat`, {
        method: "PATCH",
        json: {
          seats: selected.map((s) => ({ passengerId: seated[s.passenger]._id, seat: s.seat })),
        },
      });
      toast.success(selected.length > 0 ? "Your seats were saved." : "Your seats were removed.");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err);
      throw err; // keeps the remove dialog open with the message
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Armchair aria-hidden className="mr-2 size-4" />
        {current.length > 0 ? "Change seats" : "Choose seats"}
      </Button>
    );
  }

  return (
    <div className="grid gap-3 rounded-xl border p-4">
      <p className="text-sm text-muted-foreground">
        A seat shows the passenger number it is for:{" "}
        {seated.map((p, i) => `${i + 1} = ${p.fullName}`).join(", ")}. Infants have no seat.
      </p>
      <SeatMap
        flightId={flightId}
        cabinId={cabinId}
        selectable
        maxSeats={seated.length}
        selected={selected}
        onChange={setSelected}
      />
      {error !== null && !confirmRemove && <ErrorState title="Could not save your seats" error={error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            setSelected(current);
            setError(null);
            setOpen(false);
          }}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button
          disabled={saving || unchanged}
          onClick={() => {
            // Removing every seat gives them up, so it is confirmed first (GEN-03).
            if (selected.length === 0 && current.length > 0) setConfirmRemove(true);
            else void save().catch(() => undefined);
          }}
        >
          {saving ? "Saving…" : "Save seats"}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title="Remove your seats?"
        description="Your current seats will be released, and someone else may take them."
        confirmLabel="Remove seats"
        cancelLabel="Keep seats"
        onConfirm={save}
      />
    </div>
  );
}
