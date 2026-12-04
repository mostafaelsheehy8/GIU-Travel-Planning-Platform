"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import type { ItineraryDay } from "@/lib/itineraries/types";
import { ActivityFormDialog } from "./activity-form-dialog";
import { ActivityCard } from "./itinerary-parts";

/**
 * ITN-10: a day's activities, in the backend's order (timed ones first,
 * earliest first, then the rest), with edit and delete. ITN-12 images show
 * as thumbnails.
 */
export function ActivityList({
  itineraryId,
  day,
  currencies,
  defaultCurrency,
}: {
  itineraryId: string;
  day: ItineraryDay;
  currencies: string[];
  defaultCurrency: string;
}) {
  const router = useRouter();
  const form = {
    itineraryId,
    dayId: day.id,
    dayNumber: day.dayNumber,
    currencies,
    defaultCurrency,
  };

  return (
    <div className="grid gap-2">
      {day.activities.length > 0 && (
        <ul className="grid gap-2">
          {day.activities.map((activity) => (
            <ActivityCard
              key={activity.id}
              activity={activity}
              actions={
                <>
                  <ActivityFormDialog {...form} activity={activity} />
                  <ConfirmDialog
                    trigger={
                      <>
                        <Trash2 aria-hidden />
                        <span className="sr-only">Delete {activity.name}</span>
                      </>
                    }
                    triggerClassName={
                      buttonVariants({ variant: "ghost", size: "icon-sm" }) +
                      " bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive"
                    }
                    title={`Delete “${activity.name}”?`}
                    description={
                      activity.images.length > 0
                        ? "Its images are deleted too. This cannot be undone."
                        : "This cannot be undone."
                    }
                    confirmLabel="Delete activity"
                    pendingLabel="Deleting…"
                    cancelLabel="Keep it"
                    onConfirm={async () => {
                      await apiFetch(`/api/activities/${activity.id}`, {
                        method: "DELETE",
                      });
                      toast.success("Activity deleted.");
                      router.refresh();
                    }}
                  />
                </>
              }
            />
          ))}
        </ul>
      )}
      <div>
        <ActivityFormDialog {...form} />
      </div>
    </div>
  );
}
