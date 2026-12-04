"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { selectClass } from "@/components/admin/filter-bar";
import { FormAlert } from "@/components/forms/form-alert";
import { SuccessMessage } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { HotelProfile } from "@/lib/hotels/types";
import { cn } from "@/lib/utils";
import { CityPicker } from "./city-picker";

interface Values {
  name: string;
  address: string;
  cityId: string;
  countryCode: string;
  starClass: string;
  description: string;
  amenities: string[];
}

const EMPTY: Values = {
  name: "",
  address: "",
  cityId: "",
  countryCode: "",
  starClass: "",
  description: "",
  amenities: [],
};

function valuesOf(hotel: HotelProfile): Values {
  return {
    name: hotel.name,
    address: hotel.address,
    cityId: hotel.cityId,
    countryCode: hotel.countryCode,
    starClass: String(hotel.starClass),
    description: hotel.description ?? "",
    amenities: hotel.amenities,
  };
}

/**
 * HTL-01. Without `hotel`, an admin creates a hotel (`POST /api/hotels`).
 * With `hotel`, its moderator edits the profile (`PATCH /api/hotels/:id`).
 * Every rule is checked by the API; its field messages show under the inputs.
 */
export function HotelProfileForm({ hotel }: { hotel?: HotelProfile }) {
  const router = useRouter();
  const editing = hotel !== undefined;
  const [values, setValues] = useState<Values>(hotel ? valuesOf(hotel) : EMPTY);
  const [amenity, setAmenity] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<HotelProfile | null>(null);

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function addAmenity() {
    const value = amenity.trim();
    if (!value) return;
    // The API refuses duplicates; skip them here so the list stays clean.
    const known = values.amenities.some((a) => a.toLowerCase() === value.toLowerCase());
    if (!known) set("amenities", [...values.amenities, value]);
    setAmenity("");
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const body = {
      name: values.name,
      address: values.address,
      cityId: values.cityId,
      // Left out when not chosen, so the API reports it as a missing field.
      starClass: values.starClass === "" ? undefined : Number(values.starClass),
      description: values.description,
      amenities: values.amenities,
    };
    try {
      if (editing) {
        await apiFetch(`/api/hotels/${hotel.id}`, { method: "PATCH", json: body });
        toast.success("Hotel profile saved.");
        router.refresh();
      } else {
        const result = await apiFetch<HotelProfile>("/api/hotels", { method: "POST", json: body });
        setCreated(result);
        setValues(EMPTY);
      }
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const field = (name: string) => ({
    "aria-invalid": !!fieldMessages(error, name) || undefined,
    "aria-describedby": `${name}-error`,
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {created && (
        <SuccessMessage
          action={
            <Link href="/admin/moderators/new" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Create its moderator
            </Link>
          }
        >
          {created.name} was created. Next, create the hotel moderator who manages it.
        </SuccessMessage>
      )}
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

      <div className="grid gap-2">
        <Label htmlFor="name">Hotel name</Label>
        <Input id="name" value={values.name} onChange={(e) => set("name", e.target.value)} {...field("name")} />
        <FieldErrors id="name-error" error={error} field="name" />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="address">Address</Label>
        <Input id="address" value={values.address} onChange={(e) => set("address", e.target.value)} {...field("address")} />
        <FieldErrors id="address-error" error={error} field="address" />
      </div>

      <CityPicker
        cityId={values.cityId}
        countryCode={values.countryCode}
        onChange={(next) => setValues((current) => ({ ...current, ...next }))}
        error={error}
      />

      <div className="grid gap-2">
        <Label htmlFor="starClass">Star class</Label>
        <select
          id="starClass"
          value={values.starClass}
          onChange={(e) => set("starClass", e.target.value)}
          className={cn(selectClass, "h-9 w-fit")}
          {...field("starClass")}
        >
          <option value="">Choose</option>
          {[1, 2, 3, 4, 5].map((stars) => (
            <option key={stars} value={stars}>
              {stars} star{stars === 1 ? "" : "s"}
            </option>
          ))}
        </select>
        <FieldErrors id="starClass-error" error={error} field="starClass" />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="description">Description (optional)</Label>
        <Textarea
          id="description"
          rows={5}
          value={values.description}
          onChange={(e) => set("description", e.target.value)}
          {...field("description")}
        />
        <FieldErrors id="description-error" error={error} field="description" />
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Amenities (optional)</legend>
        {values.amenities.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Amenities">
            {values.amenities.map((item) => (
              <li key={item}>
                <Badge variant="secondary" className="gap-1 pr-1">
                  {item}
                  <button
                    type="button"
                    aria-label={`Remove ${item}`}
                    className="rounded-sm p-0.5 hover:bg-muted"
                    onClick={() => set("amenities", values.amenities.filter((a) => a !== item))}
                  >
                    <X aria-hidden className="size-3" />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input
            aria-label="New amenity"
            placeholder="For example: Pool, Free Wi-Fi"
            value={amenity}
            onChange={(e) => setAmenity(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addAmenity();
              }
            }}
            {...field("amenities")}
          />
          <Button type="button" variant="outline" onClick={addAmenity}>
            Add
          </Button>
        </div>
        <FieldErrors id="amenities-error" error={error} field="amenities" />
      </fieldset>

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save profile" : "Create hotel"}
        </Button>
      </div>
    </form>
  );
}
