"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { selectClass } from "@/components/admin/filter-bar";
import { FieldError } from "@/components/forms/field-error";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { Page } from "@/lib/api/types";
import type { AdminProvider } from "@/lib/admin/types";
import { generateTemporaryPassword } from "@/lib/admin/temporary-password";
import { cn } from "@/lib/utils";

type ModeratorRole = "HOTEL_MODERATOR" | "AIRLINE_MODERATOR";

export function NewModeratorForm() {
  const router = useRouter();
  const [role, setRole] = useState<ModeratorRole>("HOTEL_MODERATOR");
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<AdminProvider[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [provider, setProvider] = useState<AdminProvider | null>(null);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});

  const type = role === "HOTEL_MODERATOR" ? "hotel" : "airline";

  useEffect(() => setPassword(generateTemporaryPassword()), []);

  // Active providers matching the search, a moment after typing stops.
  useEffect(() => {
    let cancelled = false;
    setLoadingOptions(true);
    const timer = setTimeout(() => {
      const query = new URLSearchParams({ type, status: "active" });
      if (search.trim()) query.set("search", search.trim());
      apiFetch<Page<AdminProvider>>(`/api/admin/providers?${query}`)
        .then((page) => !cancelled && setOptions(page.data))
        .catch(() => !cancelled && setOptions([]))
        .finally(() => !cancelled && setLoadingOptions(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [type, search]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!provider) {
      setFields({ providerId: [`Choose the ${type} this moderator manages`] });
      return;
    }
    setPending(true);
    setError(null);
    setFields({});
    try {
      await apiFetch("/api/admin/moderators", {
        method: "POST",
        json: {
          name: form.get("name"),
          email: form.get("email"),
          role,
          providerId: provider.id,
          temporaryPassword: password,
        },
      });
      toast.success(`Moderator created for ${provider.name}. The invitation email is on its way.`);
      router.push(`/admin/accounts?role=${role}`);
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
        <Label htmlFor="name">Full name</Label>
        <Input id="name" name="name" autoComplete="off" aria-describedby="name-error" aria-invalid={!!fields.name} />
        <FieldError id="name-error" messages={fields.name} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="off" aria-describedby="email-error" aria-invalid={!!fields.email} />
        <FieldError id="email-error" messages={fields.email} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="role">Manages</Label>
        <select id="role" value={role} className={cn(selectClass, "h-9 w-fit")}
          onChange={(e) => { setRole(e.target.value as ModeratorRole); setProvider(null); setSearch(""); }}>
          <option value="HOTEL_MODERATOR">A hotel</option>
          <option value="AIRLINE_MODERATOR">An airline</option>
        </select>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">{type === "hotel" ? "Hotel" : "Airline"}</legend>
        {provider ? (
          <div className="flex items-center justify-between gap-3 rounded-md border p-3">
            <div>
              <div className="font-medium">{provider.name}</div>
              <div className="text-xs text-muted-foreground">{provider.detail}</div>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => setProvider(null)}>Change</Button>
          </div>
        ) : (
          <>
            <Input aria-label={`Search ${type}s by name`} placeholder={`Search ${type}s by name`} value={search}
              onChange={(e) => setSearch(e.target.value)} aria-describedby="providerId-error" />
            <ul className="max-h-56 divide-y overflow-y-auto rounded-md border" aria-busy={loadingOptions}>
              {options.length === 0 ? (
                <li className="p-3 text-sm text-muted-foreground">
                  {loadingOptions ? "Loading…" : `No active ${type}s match. Create the ${type} first.`}
                </li>
              ) : (
                options.map((option) => (
                  <li key={option.id}>
                    <button type="button" onClick={() => setProvider(option)}
                      className="flex w-full items-center justify-between gap-3 p-3 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                      <span className="font-medium">{option.name}</span>
                      <span className="text-xs text-muted-foreground">{option.detail}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </>
        )}
        <FieldError id="providerId-error" messages={fields.providerId} />
      </fieldset>
      <div className="grid gap-2">
        <Label htmlFor="temporaryPassword">Temporary password</Label>
        <div className="flex gap-2">
          <Input id="temporaryPassword" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off"
            aria-describedby="temporaryPassword-help temporaryPassword-error" aria-invalid={!!fields.temporaryPassword} />
          <Button type="button" variant="outline" onClick={() => setPassword(generateTemporaryPassword())}>New</Button>
        </div>
        <p id="temporaryPassword-help" className="text-xs text-muted-foreground">
          Sent in the invitation email. The moderator must replace it at the first login.
        </p>
        <FieldError id="temporaryPassword-error" messages={fields.temporaryPassword} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create moderator"}</Button>
        <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
      </div>
    </form>
  );
}
