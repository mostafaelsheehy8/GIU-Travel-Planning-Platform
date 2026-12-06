"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { SuccessMessage } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { ImageUpload } from "@/components/shared/image-upload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { Airline } from "@/lib/flights/types";
import { AirlineMark } from "./flight-result-card";

/**
 * FLT-01: the moderator edits their airline's name and code with
 * `PATCH /api/airlines/:id` (JSON). The API checks every rule (name not
 * empty, code 2 or 3 uppercase letters or digits, code unique: 409) and its
 * messages show under the inputs.
 */
export function AirlineProfileForm({ airline }: { airline: Airline }) {
  const router = useRouter();
  const [name, setName] = useState(airline.name);
  const [code, setCode] = useState(airline.code);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setSaved(false);
    try {
      await apiFetch<Airline>(`/api/airlines/${airline.id}`, { method: "PATCH", json: { name, code } });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const field = (key: string) => ({
    "aria-invalid": !!fieldMessages(error, key) || undefined,
    "aria-describedby": `${key}-hint ${key}-error`,
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {saved && <SuccessMessage>Airline profile saved.</SuccessMessage>}
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

      <div className="grid gap-2">
        <Label htmlFor="name">Airline name</Label>
        <Input id="name" value={name} onChange={(e) => setName(e.target.value)} {...field("name")} />
        <p id="name-hint" className="sr-only">
          Shown to travellers on search results and flight pages.
        </p>
        <FieldErrors id="name-error" error={error} field="name" />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="code">Airline code</Label>
        <Input
          id="code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="off"
          className="w-32"
          {...field("code")}
        />
        <p id="code-hint" className="text-xs text-muted-foreground">
          2 or 3 uppercase letters or digits, for example MS. Must not be used by another airline.
        </p>
        <FieldErrors id="code-error" error={error} field="code" />
      </div>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}

/**
 * FLT-01, GEN-08: the airline's logo. Member 6's ImageUpload checks the file
 * (JPG or PNG, 5 MB, one file) and sends it as the multipart field "logo"
 * with `PATCH /api/airlines/:id`. A new logo replaces the old one, so the
 * picker always allows one file.
 */
export function AirlineLogoForm({ airline }: { airline: Airline }) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);

  return (
    <div className="grid gap-4">
      {saved && <SuccessMessage>Logo updated.</SuccessMessage>}
      <div className="flex items-center gap-3">
        <AirlineMark name={airline.name} logoUrl={airline.logoUrl} />
        <p className="text-sm text-muted-foreground">
          {airline.logoUrl ? "Current logo. Uploading a new one replaces it." : "No logo yet."}
        </p>
      </div>
      <ImageUpload<Airline>
        kind="airline-logo"
        label={airline.logoUrl ? "New logo" : "Logo"}
        uploadPath={`/api/airlines/${airline.id}`}
        method="PATCH"
        onUploaded={() => {
          setSaved(true);
          router.refresh();
        }}
      />
    </div>
  );
}
