"use client";

import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { CONFIRM_BODY, ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { handleDaysChanged } from "@/lib/itineraries/days-changed";

/**
 * ITN-08: move a day one place up or down (buttons, so it works with the
 * keyboard and needs no drag-and-drop package). ITN-07: delete a day after
 * confirmation. The backend renumbers the days and recalculates the dates
 * and city groups; the page then reloads them.
 */
export function DayActions({
  itineraryId,
  dayId,
  dayNumber,
  dayCount,
  activityCount,
}: {
  itineraryId: string;
  dayId: string;
  dayNumber: number;
  dayCount: number;
  activityCount: number;
}) {
  const router = useRouter();
  const [moving, setMoving] = useState(false);

  async function move(position: number) {
    setMoving(true);
    try {
      await apiFetch(`/api/itineraries/${itineraryId}/days/reorder`, { method: "PATCH", json: { dayId, position } });
      router.refresh();
    } catch (err) {
      if (!handleDaysChanged(err, router.refresh)) toast.error(errorMessage(err));
    } finally {
      setMoving(false);
    }
  }

  return (
    <div className="flex items-center">
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => void move(dayNumber - 1)}
        disabled={moving || dayNumber === 1}
        aria-label={`Move day ${dayNumber} up`}
      >
        <ArrowUp aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => void move(dayNumber + 1)}
        disabled={moving || dayNumber === dayCount}
        aria-label={`Move day ${dayNumber} down`}
      >
        <ArrowDown aria-hidden />
      </Button>
      <ConfirmDialog
        trigger={
          <>
            <Trash2 aria-hidden />
            <span className="sr-only">Delete day {dayNumber}</span>
          </>
        }
        triggerClassName={buttonVariants({ variant: "ghost", size: "icon-sm" }) + " bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive"}
        title={`Delete day ${dayNumber}?`}
        description={
          <>
            {activityCount > 0 &&
              `Its ${activityCount === 1 ? "activity" : `${activityCount} activities`}, images and costs are deleted too. `}
            The days after it move up one place. This cannot be undone.
          </>
        }
        confirmLabel="Delete day"
        pendingLabel="Deleting…"
        cancelLabel="Keep it"
        onConfirm={async () => {
          await apiFetch(`/api/itineraries/${itineraryId}/days/${dayId}`, { method: "DELETE", json: CONFIRM_BODY });
          toast.success(`Day ${dayNumber} deleted.`);
          router.refresh();
        }}
      />
    </div>
  );
}
