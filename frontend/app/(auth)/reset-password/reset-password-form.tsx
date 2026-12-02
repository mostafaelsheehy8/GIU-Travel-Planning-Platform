"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FieldError } from "@/components/forms/field-error";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("newPassword") !== form.get("confirm")) {
      setFields({ confirm: ["The two passwords are different"] });
      return;
    }
    setPending(true);
    setError(null);
    setFields({});
    try {
      await apiFetch("/api/auth/reset-password", {
        method: "POST",
        json: { token, newPassword: form.get("newPassword") },
      });
      // The backend also signs every session out.
      toast.success("Password changed. Log in with your new password.");
      router.replace("/login");
    } catch (err) {
      if (err instanceof ApiError) setFields(err.fieldErrors);
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert>
        {error}
        {error && !Object.keys(fields).length && (
          <>
            {" "}
            <Link href="/forgot-password" className="underline">Send a new link</Link>
          </>
        )}
      </FormAlert>
      <div className="grid gap-2">
        <Label htmlFor="newPassword">New password</Label>
        <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password"
          aria-describedby="newPassword-help newPassword-error" aria-invalid={!!fields.newPassword} />
        <p id="newPassword-help" className="text-xs text-muted-foreground">
          At least 8 characters, with a letter and a number.
        </p>
        <FieldError id="newPassword-error" messages={fields.newPassword} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="confirm">Repeat the new password</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password"
          aria-describedby="confirm-error" aria-invalid={!!fields.confirm} />
        <FieldError id="confirm-error" messages={fields.confirm} />
      </div>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save new password"}</Button>
    </form>
  );
}
