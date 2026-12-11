"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-provider";
import { ResendVerificationButton } from "@/components/auth/resend-verification-button";
import { FieldError } from "@/components/forms/field-error";
import { FormAlert } from "@/components/forms/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { CurrentUser } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** "EGP — Egyptian Pound", from the browser's own currency names. */
function currencyLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames(["en"], { type: "currency" }).of(code);
    return name && name !== code ? `${code} — ${name}` : code;
  } catch {
    return code;
  }
}

/**
 * `currencies`: the supported codes from GET /api/currencies (GEN-12). If the
 * list could not be loaded it is empty, and a 3-letter code field is shown.
 */
export function ProfileForm({ user, currencies }: { user: CurrentUser; currencies: string[] }) {
  const router = useRouter();
  const { reload } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const currency = String(form.get("preferredCurrency") ?? "").trim().toUpperCase();
    setPending(true);
    setError(null);
    setFields({});
    try {
      await apiFetch("/api/users/me", {
        method: "PATCH",
        json: {
          name: form.get("name"),
          // An empty phone removes it (ACC-09).
          phone: String(form.get("phone") ?? "").trim(),
          ...(currency ? { preferredCurrency: currency } : {}),
        },
      });
      await reload();
      toast.success("Profile saved.");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setFields(err.fieldErrors);
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <FormAlert>{error}</FormAlert>
      <div className="grid gap-2">
        <Label htmlFor="email">Email</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input id="email" value={user.email} readOnly disabled className="flex-1" />
          {user.emailVerified ? (
            <Badge variant="secondary">Verified</Badge>
          ) : (
            <Badge variant="destructive">Not verified</Badge>
          )}
        </div>
        {!user.emailVerified && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>Verify your email to book flights and hotels.</span>
            <ResendVerificationButton size="sm" />
          </div>
        )}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="name">Full name</Label>
        <Input id="name" name="name" defaultValue={user.name} autoComplete="name"
          aria-describedby="name-error" aria-invalid={!!fields.name} />
        <FieldError id="name-error" messages={fields.name} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="phone">Phone <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Input id="phone" name="phone" type="tel" defaultValue={user.phone ?? ""} autoComplete="tel"
          placeholder="+20 100 123 4567" aria-describedby="phone-help phone-error" aria-invalid={!!fields.phone} />
        <p id="phone-help" className="text-xs text-muted-foreground">Leave empty to remove it.</p>
        <FieldError id="phone-error" messages={fields.phone} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="preferredCurrency">
          Preferred currency <span className="font-normal text-muted-foreground">(for itinerary budgets)</span>
        </Label>
        {currencies.length > 0 ? (
          <select id="preferredCurrency" name="preferredCurrency" defaultValue={user.preferredCurrency ?? ""}
            aria-describedby="preferredCurrency-help preferredCurrency-error" aria-invalid={!!fields.preferredCurrency}
            className={cn("h-9 w-full max-w-sm rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
            {!user.preferredCurrency && <option value="">Not chosen (USD is used)</option>}
            {currencies.map((code) => (
              <option key={code} value={code}>{currencyLabel(code)}</option>
            ))}
          </select>
        ) : (
          <Input id="preferredCurrency" name="preferredCurrency" defaultValue={user.preferredCurrency ?? ""}
            maxLength={3} placeholder="USD" className="w-28 uppercase"
            aria-describedby="preferredCurrency-help preferredCurrency-error" aria-invalid={!!fields.preferredCurrency} />
        )}
        <p id="preferredCurrency-help" className="text-xs text-muted-foreground">
          Itinerary budgets are converted to it. Bookings are always charged in USD.
        </p>
        <FieldError id="preferredCurrency-error" messages={fields.preferredCurrency} />
      </div>
      <div>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  );
}
