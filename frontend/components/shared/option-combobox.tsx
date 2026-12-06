"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface ComboOption {
  /** What onChange returns, e.g. a city_id or currency code. */
  value: string;
  /** Shown in the input once chosen. */
  label: string;
  /** A second, muted line in the list. */
  hint?: string;
}

/**
 * Internal building block of the GEN-12 pickers (PlacePicker, CurrencyPicker):
 * the same searchable dropdown as AirportPicker, for a short list that is
 * already loaded and filtered in the browser. Pages use the pickers, not this.
 */
export function OptionCombobox({
  id,
  label,
  options,
  value,
  onChange,
  loading,
  error,
  onRetry,
  placeholder,
  emptyText = "Nothing matches",
  required,
  disabled,
  invalid,
  describedBy,
  className,
}: {
  id: string;
  label: string;
  options: ComboOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  loading?: boolean;
  /** The list could not be loaded; shown inside the dropdown. */
  error?: string | null;
  onRetry?: () => void;
  placeholder?: string;
  emptyText?: string;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}) {
  const listId = useId();
  const selected = options.find((o) => o.value === value) ?? null;
  const [text, setText] = useState(selected?.label ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // Show the chosen option once it (or the list) arrives. A null value does
  // not clear the text, because typing clears the value; blur clears it.
  useEffect(() => {
    if (selected) setText(selected.label);
  }, [selected]);

  const query = selected && text === selected.label ? "" : text.trim().toLowerCase();
  const results = useMemo(
    () =>
      query
        ? options.filter((o) =>
            [o.value, o.label, o.hint ?? ""].some((s) => s.toLowerCase().includes(query)),
          )
        : options,
    [options, query],
  );

  function choose(option: ComboOption) {
    onChange(option.value);
    setText(option.label);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && open && results[active]) {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setText(selected?.label ?? "");
    }
  }

  const optionId = (i: number) => `${listId}-opt-${i}`;

  return (
    <div className={cn("relative grid gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input
        id={id}
        role="combobox"
        autoComplete="off"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? optionId(active) : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        value={text}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => {
          // Let a click on an option land first.
          setTimeout(() => {
            setOpen(false);
            setText(selected?.label ?? "");
          }, 150);
        }}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setActive(0);
          if (value) onChange(null);
        }}
        onKeyDown={onKeyDown}
      />

      {open && (
        <div className="absolute top-full z-50 mt-1 w-full overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md">
          <ul id={listId} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto py-1">
            {results.map((o, i) => (
              <li
                key={o.value}
                id={optionId(i)}
                role="option"
                aria-selected={o.value === value}
                className={cn("cursor-pointer px-3 py-2 text-sm", i === active && "bg-muted")}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(o)}
              >
                <span className="font-medium">{o.label}</span>
                {o.hint && <span className="block text-xs text-muted-foreground">{o.hint}</span>}
              </li>
            ))}
          </ul>
          {loading && (
            <p role="status" className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden className="size-4 animate-spin" /> Loading…
            </p>
          )}
          {!loading && error && (
            <p role="alert" className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm text-destructive">
              {error}
              {onRetry && (
                <button
                  type="button"
                  className="text-primary underline-offset-4 hover:underline"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={onRetry}
                >
                  Try again
                </button>
              )}
            </p>
          )}
          {!loading && !error && results.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              {text.trim() ? `${emptyText} “${text.trim()}”.` : `${emptyText}.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
