"use client";

import { CurrencyPicker } from "@/components/shared/currency-picker";
import { FieldErrors } from "@/components/shared/field-errors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { minorUnitDigits } from "@/lib/format";

/**
 * An amount typed as a normal number ("12.50") with its currency, for
 * activity costs (ITN-10), budget entries (ITN-14) and transport costs
 * (ITN-16). The currency is the shared CurrencyPicker (GEN-12). The form
 * turns the text into the smallest unit with parseAmount.
 */
export function MoneyField({
  id,
  label,
  amount,
  onAmountChange,
  currency,
  onCurrencyChange,
  messages,
}: {
  id: string;
  /** The amount's label, e.g. "Amount" or "Cost (optional)". */
  label: React.ReactNode;
  amount: string;
  onAmountChange: (text: string) => void;
  currency: string;
  onCurrencyChange: (code: string) => void;
  /** The API's and the form's messages for the amount and currency. */
  messages: string[];
}) {
  const invalid = messages.length > 0;
  const noDecimals = minorUnitDigits(currency) === 0;
  return (
    <div className="grid gap-2">
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <div className="grid content-start gap-1.5">
          <Label htmlFor={id}>{label}</Label>
          <Input
            id={id}
            inputMode={noDecimals ? "numeric" : "decimal"}
            value={amount}
            onChange={(e) => onAmountChange(e.target.value)}
            placeholder={noDecimals ? "1500" : "12.50"}
            aria-invalid={invalid}
            aria-describedby={`${id}-error`}
          />
        </div>
        <CurrencyPicker
          id={`${id}-currency`}
          label="Currency"
          value={currency}
          // Clearing the box keeps the last currency: an amount always has one.
          onChange={(code) => code && onCurrencyChange(code)}
          invalid={invalid}
          describedBy={`${id}-error`}
        />
      </div>
      <FieldErrors
        id={`${id}-error`}
        messages={invalid ? messages : undefined}
      />
    </div>
  );
}
