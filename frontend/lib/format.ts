/**
 * Shared formatting. Money from the API is integer cents (PAY-04), shown in
 * its currency. Dates are shown in English, day first.
 */
export function formatMoney(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

export function formatDate(value: string | Date): string {
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function formatDateTime(value: string | Date): string {
  return new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "2026-12-02" for <input type="date"> and API date filters. */
export function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}
