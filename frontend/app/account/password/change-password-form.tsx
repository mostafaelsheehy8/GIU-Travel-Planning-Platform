"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-provider";
import { FieldError } from "@/components/forms/field-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { homeFor } from "@/lib/auth/roles";

export function ChangePasswordForm() {
  const router = useRouter();
  const { user, reload } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    if (form.get("newPassword") !== form.get("confirm")) {
      setFields({ confirm: ["The two new passwords are different"] });
      return;
    }
    setPending(true);
    setError(null);
    setFields({});
    try {
      await apiFetch("/api/auth/change-password", {
        method: "PATCH",
        json: {
          currentPassword: form.get("currentPassword"),
          newPassword: form.get("newPassword"),
        },
      });
      formElement.reset();
      await reload();
      toast.success("Password changed.");
      router.replace(user ? homeFor(user.role) : "/");
      router.refresh();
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
        <Label htmlFor="currentPassword">Current password</Label>
        <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password"
          aria-describedby="currentPassword-error" aria-invalid={!!fields.currentPassword} />
        <FieldError id="currentPassword-error" messages={fields.currentPassword} />
      </div>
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
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Change password"}</Button>
    </form>
  );
}
