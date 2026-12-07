"use client";

import Link from "next/link";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { SuccessMessage } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { Airline } from "@/lib/flights/types";

/**
 * FLT-01 (admin half): an admin creates an airline with `POST /api/airlines`.
 * The API checks every rule (name not empty, code 2 or 3 uppercase letters or
 * digits); its 400 messages show under the inputs. A used code is a 409
 * without field details, so its message is shown under Code here.
 * Logo and policies are added later by the airline's moderator.
 */
export function AirlineCreateForm() {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<Airline | null>(null);

  const codeTaken = error instanceof ApiError && error.status === 409;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setCreated(null);
    try {
      const airline = await apiFetch<Airline>("/api/airlines", { method: "POST", json: { name, code } });
      setCreated(airline);
      setName("");
      setCode("");
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const field = (key: string, invalid = false) => ({
    "aria-invalid": invalid || !!fieldMessages(error, key) || undefined,
    "aria-describedby": `${key}-hint ${key}-error`,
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
          {created.name} ({created.code}) was created. Next, create the airline moderator who manages it.
        </SuccessMessage>
      )}
      {/* The 409 is shown under Code instead of here. */}
      <FormAlert>{error && !codeTaken ? errorMessage(error) : null}</FormAlert>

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
          {...field("code", codeTaken)}
        />
        <p id="code-hint" className="text-xs text-muted-foreground">
          2 or 3 uppercase letters or digits, for example MS. Must not be used by another airline.
        </p>
        <FieldErrors
          id="code-error"
          messages={codeTaken ? [(error as ApiError).message] : undefined}
          error={error}
          field="code"
        />
      </div>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create airline"}
        </Button>
      </div>
    </form>
  );
}
