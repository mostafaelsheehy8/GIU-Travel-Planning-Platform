"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { Spinner, SuccessMessage } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { CABIN_CLASSES, cabinLabel, type CabinClass, type Flight } from "@/lib/flights/types";
import { CabinFields, cabinBody, emptyCabin, type CabinDraft } from "./cabin-fields";

/**
 * FLT-04: add a cabin class to a Scheduled flight,
 * `POST /api/flights/:id/cabins`. Allowed after the flight has bookings.
 * Classes the flight already has cannot be picked; the API also refuses a
 * repeated class (409).
 */
export function AddCabinForm({ flightId, existingClasses }: { flightId: string; existingClasses: CabinClass[] }) {
  const router = useRouter();
  const free = CABIN_CLASSES.filter((c) => !existingClasses.includes(c.value));
  const [draft, setDraft] = useState<CabinDraft>(() => emptyCabin(free[0]?.value ?? ""));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [added, setAdded] = useState<CabinClass | null>(null);

  if (free.length === 0 && !added) {
    return <p className="text-sm text-muted-foreground">This flight already has all four cabin classes.</p>;
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setAdded(null);
    try {
      const addedClass = draft.class || null;
      await apiFetch<Flight>(`/api/flights/${flightId}/cabins`, { method: "POST", json: cabinBody(draft) });
      setAdded(addedClass);
      const left = free.filter((c) => c.value !== addedClass);
      setDraft(emptyCabin(left[0]?.value ?? ""));
      router.refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      {added && <SuccessMessage>{cabinLabel(added)} cabin added.</SuccessMessage>}
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>
      {free.length > 0 && (
        <>
          <CabinFields
            idPrefix="new-cabin"
            prefix=""
            value={draft}
            onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
            error={error}
            takenClasses={existingClasses}
          />
          <div>
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner label="Adding…" /> : "Add cabin"}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}
