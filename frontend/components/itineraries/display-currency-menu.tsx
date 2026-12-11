"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { CurrencyPicker } from "@/components/shared/currency-picker";
import { Spinner } from "@/components/shared/feedback";

/**
 * ITN-18: the currency the budget is shown in, with the shared CurrencyPicker.
 * It is kept in the URL (`?currency=EUR`) and does not change the profile's
 * preferred currency.
 */
export function DisplayCurrencyMenu({
  itineraryId,
  value,
}: {
  itineraryId: string;
  value: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex items-end gap-2">
      <CurrencyPicker
        id="display-currency"
        label="Show in"
        value={value}
        disabled={pending}
        className="w-52"
        onChange={(code) =>
          code &&
          startTransition(() =>
            router.push(
              `/account/itineraries/${itineraryId}?tab=budget&currency=${encodeURIComponent(code)}`,
            ),
          )
        }
      />
      {pending && <Spinner label="Converting…" className="pb-1.5" />}
    </div>
  );
}
