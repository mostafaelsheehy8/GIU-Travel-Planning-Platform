"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Spinner } from "@/components/shared/feedback";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { SELECT_CLASS } from "./money-field";

/**
 * ITN-18: the currency the budget is shown in. It is kept in the URL
 * (`?currency=EUR`) and does not change the profile's preferred currency.
 */
export function DisplayCurrencyMenu({
  itineraryId,
  value,
  currencies,
}: {
  itineraryId: string;
  value: string;
  currencies: string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const options = currencies.includes(value) ? currencies : [value, ...currencies];

  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="display-currency" className="text-sm font-normal text-muted-foreground">
        Show in
      </Label>
      <select
        id="display-currency"
        value={value}
        disabled={pending}
        onChange={(e) =>
          startTransition(() =>
            router.push(`/account/itineraries/${itineraryId}?tab=budget&currency=${encodeURIComponent(e.target.value)}`),
          )
        }
        className={cn(SELECT_CLASS)}
      >
        {options.map((code) => (
          <option key={code} value={code}>
            {code}
          </option>
        ))}
      </select>
      {pending && <Spinner label="Converting…" />}
    </div>
  );
}
