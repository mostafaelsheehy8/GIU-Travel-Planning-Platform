import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { Page } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** GEN-05: every paged list uses 10 rows per page. */
export const PAGE_SIZE = 10;

/**
 * GEN-05: page controls for a `Page<T>` from the API
 * (`{ data, page, pageSize, total, totalPages }`, pages start at 1).
 *
 * Link mode (default, works in Server Components without JavaScript): each
 * page is a `?page=N` link that keeps the other query values in `params`.
 *
 *   <Pagination page={result} params={{ q, from, to }} />
 *
 * Callback mode (Client Components that keep the page in state):
 *
 *   <Pagination page={result} onPageChange={setPage} />
 *
 * Two lists on one page: give the second its own query key, e.g.
 * `pageKey="ipage"`, so each keeps its own page.
 *
 * Shows only the total when everything fits on one page.
 */
export function Pagination({
  page: result,
  params = {},
  pageKey = "page",
  onPageChange,
  className,
}: {
  page: Pick<Page<unknown>, "page" | "totalPages" | "total">;
  /** The current query string values, page excluded (link mode). */
  params?: Record<string, string | string[] | undefined>;
  /** The query key for this list's page (link mode). Default "page". */
  pageKey?: string;
  /** Switches to buttons instead of links. */
  onPageChange?: (page: number) => void;
  className?: string;
}) {
  const { page, totalPages, total } = result;
  const summary = (
    <p className="text-sm text-muted-foreground" aria-live="polite">
      {totalPages > 1 ? `Page ${page} of ${totalPages} · ` : ""}
      {total} in total
    </p>
  );
  if (totalPages <= 1) return <div className={className}>{summary}</div>;

  const href = (target: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (key === pageKey || value === undefined || value === "") continue;
      for (const v of Array.isArray(value) ? value : [value]) query.append(key, v);
    }
    query.set(pageKey, String(target));
    return `?${query.toString()}`;
  };

  const item = (target: number, label: React.ReactNode, ariaLabel: string, current = false) => {
    const disabled = target < 1 || target > totalPages;
    const variant = current ? "default" : "outline";
    if (onPageChange) {
      return (
        <Button
          key={ariaLabel}
          variant={variant}
          size="sm"
          aria-label={ariaLabel}
          aria-current={current ? "page" : undefined}
          disabled={disabled || current}
          onClick={() => onPageChange(target)}
        >
          {label}
        </Button>
      );
    }
    return (
      <Link
        key={ariaLabel}
        href={href(target)}
        aria-label={ariaLabel}
        aria-current={current ? "page" : undefined}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : undefined}
        className={cn(buttonVariants({ variant, size: "sm" }), disabled && "pointer-events-none opacity-50")}
      >
        {label}
      </Link>
    );
  };

  return (
    <nav aria-label="Pages" className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      {summary}
      <div className="flex flex-wrap items-center gap-1">
        {item(page - 1, <><ChevronLeft aria-hidden /><span className="hidden sm:inline">Previous</span></>, "Previous page")}
        {pageWindow(page, totalPages).map((n, i) =>
          n === null ? (
            <span key={`gap-${i}`} aria-hidden className="px-1 text-sm text-muted-foreground">…</span>
          ) : (
            // Numbers are hidden on the smallest screens; Previous/Next and the summary stay.
            <span key={n} className="hidden sm:contents">
              {item(n, n, `Page ${n}`, n === page)}
            </span>
          ),
        )}
        {item(page + 1, <><span className="hidden sm:inline">Next</span><ChevronRight aria-hidden /></>, "Next page")}
      </div>
    </nav>
  );
}

/** First, last and up to two pages either side of the current one; null is a gap. */
function pageWindow(page: number, totalPages: number): (number | null)[] {
  const pages = new Set([1, totalPages]);
  for (let n = page - 1; n <= page + 1; n++) if (n >= 1 && n <= totalPages) pages.add(n);
  const sorted = [...pages].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push(null);
    out.push(n);
  });
  return out;
}
