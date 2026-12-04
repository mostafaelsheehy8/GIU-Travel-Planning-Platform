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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { type Country, type ItineraryDetail, MAX_TITLE_LENGTH } from "@/lib/itineraries/types";
import { CountryPicker } from "./country-picker";

/**
 * ITN-01: create an itinerary (title, one or more countries, start date), or
 * edit those details when `itinerary` is given. The backend validates
 * everything; its field messages show under each input (GEN-02). A new
 * itinerary starts private with no days, and opens in the editor.
 */
export function ItineraryFormDialog({
  countries,
  itinerary,
  label,
  variant = "default",
}: {
  countries: Country[];
  /** Edit this itinerary instead of creating one. */
  itinerary?: Pick<ItineraryDetail, "id" | "title" | "countryCodes" | "startDate">;
  label?: string;
  variant?: "default" | "outline";
}) {
  const router = useRouter();
  const editing = itinerary !== undefined;
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [countryCodes, setCountryCodes] = useState<string[]>([]);
  const [startDate, setStartDate] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    setError(null);
    // Start from the saved values each time, so a cancelled edit leaves nothing behind.
    setTitle(next && itinerary ? itinerary.title : "");
    setCountryCodes(next && itinerary ? itinerary.countryCodes : []);
    setStartDate(next && itinerary ? itinerary.startDate : "");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const body = { title, countryCodes, startDate };
      if (editing) {
        await apiFetch(`/api/itineraries/${itinerary.id}`, { method: "PATCH", json: body });
        toast.success("Details saved.");
        setPending(false);
        changeOpen(false);
        router.refresh();
      } else {
        const created = await apiFetch<ItineraryDetail>("/api/itineraries", { method: "POST", json: body });
        toast.success("Itinerary created. Add its first day.");
        router.push(`/account/itineraries/${created.id}`);
      }
    } catch (err) {
      setError(err);
      setPending(false);
    }
  }

  const Icon = editing ? Pencil : Plus;
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger className={buttonVariants({ variant, size: editing ? "sm" : "default" })}>
        <Icon aria-hidden />
        {label ?? (editing ? "Edit details" : "New itinerary")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit details" : "New itinerary"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "A new start date moves every day with it."
              : "It starts private. You add days and make it public later."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

          <div className="grid gap-2">
            <Label htmlFor="itinerary-title">Title</Label>
            <Input
              id="itinerary-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={MAX_TITLE_LENGTH}
              placeholder="Five days in Egypt"
              autoFocus
              aria-invalid={!!fieldMessages(error, "title")}
              aria-describedby="itinerary-title-error"
            />
            <FieldErrors id="itinerary-title-error" error={error} field="title" />
          </div>

          <div className="grid gap-2">
            <Label>Countries</Label>
            <CountryPicker
              countries={countries}
              value={countryCodes}
              onChange={setCountryCodes}
              invalid={!!fieldMessages(error, "countryCodes")}
              describedBy="itinerary-countries-error"
            />
            <FieldErrors id="itinerary-countries-error" error={error} field="countryCodes" />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="itinerary-start">Start date</Label>
            <Input
              id="itinerary-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-invalid={!!fieldMessages(error, "startDate")}
              aria-describedby="itinerary-start-error"
            />
            <FieldErrors id="itinerary-start-error" error={error} field="startDate" />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? (
                <Spinner label={editing ? "Saving…" : "Creating…"} className="text-primary-foreground" />
              ) : editing ? (
                "Save details"
              ) : (
                "Create itinerary"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
