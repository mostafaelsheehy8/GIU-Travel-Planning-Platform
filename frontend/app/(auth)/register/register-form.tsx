"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FieldError } from "@/components/forms/field-error";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { loginHref, safeNext } from "@/lib/auth/roles";

export function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    setFields({});
    try {
      await apiFetch("/api/auth/register", {
        method: "POST",
        json: {
          name: form.get("name"),
          email: form.get("email"),
          password: form.get("password"),
          consent,
        },
      });
      toast.success("Account created. Check your email for the verification link, then log in.");
      router.replace(loginHref(safeNext(params.get("next")) ?? "/"));
    } catch (err) {
      if (err instanceof ApiError) setFields(err.fieldErrors);
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-2">
        <Label htmlFor="name">Full name</Label>
        <Input id="name" name="name" autoComplete="name" required aria-describedby="name-error" aria-invalid={!!fields.name} />
        <FieldError id="name-error" messages={fields.name} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required aria-describedby="email-error" aria-invalid={!!fields.email} />
        <FieldError id="email-error" messages={fields.email} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" required
          aria-describedby="password-help password-error" aria-invalid={!!fields.password} />
        <p id="password-help" className="text-xs text-muted-foreground">
          At least 8 characters, with a letter and a number.
        </p>
        <FieldError id="password-error" messages={fields.password} />
      </div>
      <div className="grid gap-2">
        <div className="flex items-start gap-2">
          <Checkbox id="consent" checked={consent} onCheckedChange={(value) => setConsent(value === true)}
            aria-describedby="consent-error" />
          <Label htmlFor="consent" className="text-sm font-normal leading-snug">
            I agree to the terms of use and the privacy policy.
          </Label>
        </div>
        <FieldError id="consent-error" messages={fields.consent} />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="text-foreground underline-offset-4 hover:underline">Log in</Link>
      </p>
    </form>
  );
}
