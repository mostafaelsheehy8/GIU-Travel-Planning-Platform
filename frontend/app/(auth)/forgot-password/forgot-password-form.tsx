"use client";

import Link from "next/link";
import { useState } from "react";
import { FieldError } from "@/components/forms/field-error";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";

export function ForgotPasswordForm() {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    setFields({});
    try {
      await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        json: { email: form.get("email") },
      });
      setSent(true);
    } catch (err) {
      if (err instanceof ApiError) setFields(err.fieldErrors);
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  // The same answer whether or not the email has an account (no account lookup).
  if (sent) {
    return (
      <div className="grid gap-4">
        <FormAlert tone="success">
          If an account uses that email, a reset link is on its way. Check your inbox and spam folder.
        </FormAlert>
        <Link href="/login" className="text-center text-sm underline-offset-4 hover:underline">
          Back to log in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert>{error}</FormAlert>
      <div className="grid gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required
          aria-describedby="email-error" aria-invalid={!!fields.email} />
        <FieldError id="email-error" messages={fields.email} />
      </div>
      <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</Button>
      <Link href="/login" className="text-center text-sm text-muted-foreground underline-offset-4 hover:underline">
        Back to log in
      </Link>
    </form>
  );
}
