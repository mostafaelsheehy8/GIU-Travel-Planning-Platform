"use client";

import { Clock, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { formatItineraryMoney } from "@/lib/itineraries/money";
import type { ItineraryDay } from "@/lib/itineraries/types";
import { ActivityFormDialog } from "./activity-form-dialog";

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
  const form = { itineraryId, dayId: day.id, dayNumber: day.dayNumber, currencies, defaultCurrency };

  return (
    <div className="grid gap-2">
      {day.activities.length > 0 && (
        <ul className="grid gap-2">
          {day.activities.map((activity) => (
            <li key={activity.id} className="grid gap-2 rounded-lg bg-muted/50 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="grid min-w-0 gap-0.5">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                    {activity.time && (
                      <span className="inline-flex items-center gap-1 font-normal text-muted-foreground tabular-nums">
                        <Clock aria-hidden className="size-3.5" />
                        {activity.time}
                      </span>
                    )}
                    <span className="break-words">{activity.name}</span>
                  </p>
                  <p className="text-sm whitespace-pre-line text-muted-foreground">{activity.description}</p>
                  {activity.cost && (
                    <p className="text-sm tabular-nums">{formatItineraryMoney(activity.cost.amount, activity.cost.currency)}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center">
                  <ActivityFormDialog {...form} activity={activity} />
                  <ConfirmDialog
                    trigger={
                      <>
                        <Trash2 aria-hidden />
                        <span className="sr-only">Delete {activity.name}</span>
                      </>
                    }
                    triggerClassName={buttonVariants({ variant: "ghost", size: "icon-sm" }) + " bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive"}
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
                      await apiFetch(`/api/activities/${activity.id}`, { method: "DELETE" });
                      toast.success("Activity deleted.");
                      router.refresh();
                    }}
                  />
                </div>
              </div>
              {activity.images.length > 0 && (
                <ul className="flex gap-1.5" aria-label={`Images of ${activity.name}`}>
                  {activity.images.map((image, i) => (
                    <li key={image.id}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- served by the backend under /uploads */}
                      <img
                        src={image.url}
                        alt={`${activity.name}, image ${i + 1}`}
                        loading="lazy"
                        className="size-14 rounded-md object-cover"
                      />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      <div>
        <ActivityFormDialog {...form} />
      </div>
    </div>
  );
}
