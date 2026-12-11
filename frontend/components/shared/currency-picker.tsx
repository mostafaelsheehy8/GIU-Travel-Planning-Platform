"use client";

import { useMemo } from "react";
import { OptionCombobox, type ComboOption } from "./option-combobox";
import { useReferenceList, type Currency } from "./reference-data";

export type { Currency } from "./reference-data";

/**
 * "Egyptian Pound" for "EGP", from the browser's own currency names, or null.
 * The same source as the profile page's currency list (ACC-09).
 */
export function currencyName(code: string): string | null {
  try {
    const name = new Intl.DisplayNames(["en"], { type: "currency" }).of(code);
    return name && name !== code ? name : null;
  } catch {
    return null;
  }
}

/**
 * GEN-12: pick one of the supported currencies (`GET /api/currencies`,
 * the distinct currencies of the reference countries). The value is the
 * ISO 4217 code, e.g. "EGP", as the API expects.
 *
 *   const [currency, setCurrency] = useState<string | null>("USD");
 *   <CurrencyPicker id="currency" label="Currency" value={currency} onChange={setCurrency} />
 *
 * With `name`, a hidden input carries the code for a plain `<form>`.
 */
export function CurrencyPicker({
  id,
  label,
  value,
  onChange,
  name,
  placeholder = "Search currencies",
  required,
  disabled,
  invalid,
  describedBy,
  className,
}: {
  id: string;
  label: string;
  value: string | null;
  onChange: (code: string | null) => void;
  name?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  /** Set when the API returned a field error for this input (GEN-02). */
  invalid?: boolean;
  /** Id of the FieldErrors element, for `aria-describedby`. */
  describedBy?: string;
  className?: string;
}) {
  const { data, error, loading, retry } = useReferenceList<Currency>("/api/currencies");
  const options = useMemo<ComboOption[]>(
    () =>
      (data ?? []).map(({ code }) => {
        const fullName = currencyName(code);
        return { value: code, label: fullName ? `${code} — ${fullName}` : code };
      }),
    [data],
  );
  return (
    <>
      <OptionCombobox
        id={id}
        label={label}
        options={options}
        value={value}
        onChange={onChange}
        loading={loading}
        error={error}
        onRetry={retry}
        placeholder={placeholder}
        emptyText="No currencies match"
        required={required}
        disabled={disabled}
        invalid={invalid}
        describedBy={describedBy}
        className={className}
      />
      {name && <input type="hidden" name={name} value={value ?? ""} />}
    </>
  );
}
