"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { Page } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** One airport from `GET /api/airports` (FLT-02 / GEN-12 reference data). */
export interface Airport {
  iataCode: string;
  name: string;
  timeZone: string;
  city: { id: string; name: string };
  country: { code: string; name: string };
}

/** "CAI · Cairo International Airport, Cairo, Egypt" */
export function airportLabel(a: Airport): string {
  return `${a.iataCode} · ${a.name}, ${a.city.name}, ${a.country.name}`;
}

/**
 * GEN-12: search the seeded airports and pick one. The value is the IATA code,
 * which is what flight routes expect (API-CONTRACTS: references use dataset
 * IDs). Calls the public `GET /api/airports?q=&page=` (10 per page; `q`
 * matches the IATA code, airport name or city name).
 *
 *   const [from, setFrom] = useState<Airport | null>(null);
 *   <AirportPicker id="from" label="From" value={from} onChange={setFrom} name="from" />
 *
 * With `name`, a hidden input carries the IATA code for a plain `<form>`.
 */
export function AirportPicker({
  id,
  label,
  value,
  onChange,
  name,
  placeholder = "City, airport or IATA code",
  required,
  disabled,
  invalid,
  describedBy,
  className,
}: {
  id: string;
  label: string;
  value: Airport | null;
  onChange: (airport: Airport | null) => void;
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
  const listId = useId();
  const [text, setText] = useState(value ? airportLabel(value) : "");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Airport[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  // Show the chosen airport when the parent sets one. A null value does not
  // clear the text here, because typing itself clears the value; the text is
  // cleared on blur when nothing was chosen.
  useEffect(() => {
    if (value) setText(airportLabel(value));
  }, [value]);

  async function load(q: string, target: number) {
    const ticket = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ page: String(target) });
      if (q.trim()) query.set("q", q.trim());
      const res = await apiFetch<Page<Airport>>(`/api/airports?${query.toString()}`);
      if (ticket !== request.current) return; // a newer search started
      setResults((prev) => (target === 1 ? res.data : [...prev, ...res.data]));
      setPage(res.page);
      setTotalPages(res.totalPages);
      if (target === 1) setActive(res.data.length ? 0 : -1);
    } catch (err) {
      if (ticket === request.current) setError(errorMessage(err));
    } finally {
      if (ticket === request.current) setLoading(false);
    }
  }

  // Debounced search while the list is open.
  useEffect(() => {
    if (!open) return;
    const q = value && text === airportLabel(value) ? "" : text;
    const timer = setTimeout(() => void load(q, 1), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load is stable enough; re-run only on input
  }, [text, open]);

  function choose(airport: Airport) {
    onChange(airport);
    setText(airportLabel(airport));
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
    } else if (e.key === "Enter" && open && active >= 0 && results[active]) {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
      if (value) setText(airportLabel(value));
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
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        value={text}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          // Let a click on an option land first.
          setTimeout(() => {
            setOpen(false);
            if (value) setText(airportLabel(value));
            else setText("");
          }, 150);
        }}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          if (value) onChange(null);
        }}
        onKeyDown={onKeyDown}
      />
      {name && <input type="hidden" name={name} value={value?.iataCode ?? ""} />}

      {open && (
        <div className="absolute top-full z-50 mt-1 w-full overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md">
          <ul id={listId} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto py-1">
            {results.map((a, i) => (
              <li
                key={a.iataCode}
                id={optionId(i)}
                role="option"
                aria-selected={value?.iataCode === a.iataCode}
                className={cn(
                  "cursor-pointer px-3 py-2 text-sm",
                  i === active && "bg-muted",
                )}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(a)}
              >
                <span className="font-medium">{a.iataCode}</span> · {a.name}
                <span className="block text-xs text-muted-foreground">
                  {a.city.name}, {a.country.name}
                </span>
              </li>
            ))}
          </ul>
          {loading && (
            <p role="status" className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden className="size-4 animate-spin" /> Searching…
            </p>
          )}
          {!loading && error && (
            <p role="alert" className="px-3 py-2 text-sm text-destructive">{error}</p>
          )}
          {!loading && !error && results.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">No airports match “{text}”.</p>
          )}
          {!loading && page < totalPages && (
            <button
              type="button"
              className="w-full border-t px-3 py-2 text-left text-sm text-primary hover:bg-muted"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void load(value && text === airportLabel(value) ? "" : text, page + 1)}
            >
              Show more airports
            </button>
          )}
        </div>
      )}
    </div>
  );
}
