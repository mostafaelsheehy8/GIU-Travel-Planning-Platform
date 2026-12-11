"use client";

import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/forms/form-alert";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Spinner } from "@/components/shared/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { handleDaysChanged } from "@/lib/itineraries/days-changed";
import type { ItineraryDay } from "@/lib/itineraries/types";
import { CityPicker } from "@/components/shared/place-picker";

/**
 * ITN-05: add a day at the end (a city, optional notes), or edit a day's city
 * and notes when `day` is given. The backend gives the day its number and
 * date; this page only shows them.
 */
export function DayFormDialog({
  itineraryId,
  day,
  label,
}: {
  itineraryId: string;
  day?: Pick<ItineraryDay, "id" | "dayNumber" | "cityId" | "notes">;
  label?: string;
}) {
  const router = useRouter();
  const editing = day !== undefined;
  const [open, setOpen] = useState(false);
  const [cityId, setCityId] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    setError(null);
    setCityId(next && day ? day.cityId : "");
    setNotes(next && day ? (day.notes ?? "") : "");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      if (editing) {
        // An empty string clears the notes.
        await apiFetch(`/api/itineraries/${itineraryId}/days/${day.id}`, {
          method: "PATCH",
          json: { cityId, notes },
        });
        toast.success(`Day ${day.dayNumber} saved.`);
      } else {
        await apiFetch(`/api/itineraries/${itineraryId}/days`, {
          method: "POST",
          json: { cityId, ...(notes.trim() && { notes }) },
        });
        toast.success("Day added.");
      }
      setPending(false);
      changeOpen(false);
      router.refresh();
    } catch (err) {
      setPending(false);
      if (handleDaysChanged(err, router.refresh)) {
        changeOpen(false);
        return;
      }
      setError(err);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        className={
          editing
            ? buttonVariants({ variant: "ghost", size: "icon-sm" })
            : buttonVariants()
        }
        aria-label={editing ? `Edit day ${day.dayNumber}` : undefined}
      >
        {editing ? (
          <Pencil aria-hidden />
        ) : (
          <>
            <Plus aria-hidden />
            {label ?? "Add day"}
          </>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editing ? `Edit day ${day.dayNumber}` : "Add a day"}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? "Change where you are and your notes."
              : "It goes at the end. You can move it afterwards."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

          <div className="grid gap-2">
            <CityPicker
              id="day-city"
              label="City"
              value={cityId ? { cityId } : null}
              onChange={(city) => setCityId(city?.cityId ?? "")}
              invalid={!!fieldMessages(error, "cityId")}
              describedBy="day-city-error"
            />
            <FieldErrors id="day-city-error" error={error} field="cityId" />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="day-notes">
              Notes{" "}
              <span className="font-normal text-muted-foreground">
                (optional)
              </span>
            </Label>
            <Textarea
              id="day-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Pyramids in the morning"
              aria-invalid={!!fieldMessages(error, "notes")}
              aria-describedby="day-notes-error"
            />
            <FieldErrors id="day-notes-error" error={error} field="notes" />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => changeOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? (
                <Spinner label="Saving…" className="text-primary-foreground" />
              ) : editing ? (
                "Save day"
              ) : (
                "Add day"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
