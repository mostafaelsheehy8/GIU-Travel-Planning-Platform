"use client";

import { FieldErrors } from "@/components/shared/field-errors";
import { Input } from "@/components/ui/input";
import { minorUnitDigits } from "@/lib/itineraries/money";
import { cn } from "@/lib/utils";

/** The native select style the profile page uses for currencies (ACC-09). */
export const SELECT_CLASS =
  "h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive";

/**
 * An amount typed as a normal number ("12.50") with its currency, for
 * activity costs (ITN-10), budget entries (ITN-14) and transport costs
 * (ITN-16). The form turns the text into the smallest unit with parseAmount.
 */
export function MoneyField({
  id,
  amount,
  onAmountChange,
  currency,
  onCurrencyChange,
  currencies,
  messages,
}: {
  id: string;
  amount: string;
  onAmountChange: (text: string) => void;
  currency: string;
  onCurrencyChange: (code: string) => void;
  /** Supported currency codes (GEN-12). */
  currencies: string[];
  /** The API's and the form's messages for the amount and currency. */
  messages: string[];
}) {
  const invalid = messages.length > 0;
  // Keep the current value selectable even if the list failed to load.
  const options = currencies.includes(currency) ? currencies : [currency, ...currencies];
  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <Input
          id={id}
          inputMode={minorUnitDigits(currency) === 0 ? "numeric" : "decimal"}
          value={amount}
          onChange={(e) => onAmountChange(e.target.value)}
          placeholder={minorUnitDigits(currency) === 0 ? "1500" : "12.50"}
          aria-invalid={invalid}
          aria-describedby={`${id}-error`}
        />
        <select
          aria-label="Currency"
          value={currency}
          onChange={(e) => onCurrencyChange(e.target.value)}
          aria-invalid={invalid}
          className={cn(SELECT_CLASS)}
        >
          {options.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </div>
      <FieldErrors id={`${id}-error`} messages={invalid ? messages : undefined} />
    </div>
  );
}
