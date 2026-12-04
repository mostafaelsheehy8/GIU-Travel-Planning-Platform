"use client";

import { Plus } from "lucide-react";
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
import { type Country, MAX_TITLE_LENGTH } from "@/lib/itineraries/types";
import { CountryPicker } from "./country-picker";

/**
 * ITN-01: create an itinerary from a title, one or more countries and a start
 * date. The backend validates everything; its field messages show under each
 * input (GEN-02). A new itinerary starts private and with no days.
 */
export function NewItineraryDialog({ countries, label = "New itinerary" }: { countries: Country[]; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [countryCodes, setCountryCodes] = useState<string[]>([]);
  const [startDate, setStartDate] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) {
      setTitle("");
      setCountryCodes([]);
      setStartDate("");
      setError(null);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiFetch("/api/itineraries", { method: "POST", json: { title, countryCodes, startDate } });
      toast.success("Itinerary created.");
      setPending(false);
      changeOpen(false);
      router.refresh();
    } catch (err) {
      setError(err);
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger className={buttonVariants()}>
        <Plus aria-hidden />
        {label}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New itinerary</DialogTitle>
          <DialogDescription>It starts private. You add days and make it public later.</DialogDescription>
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
              {pending ? <Spinner label="Creating…" className="text-primary-foreground" /> : "Create itinerary"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
