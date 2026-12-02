import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Previous / next links that keep the current filters (GEN-05, 10 per page).
 * Server-rendered, so it works without JavaScript. Member 6's shared
 * pagination can replace it later with the same props.
 */
export function Pager({
  page,
  totalPages,
  total,
  params,
}: {
  page: number;
  totalPages: number;
  total: number;
  /** The current query string values, page excluded. */
  params: Record<string, string | undefined>;
}) {
  if (totalPages <= 1) return <p className="text-sm text-muted-foreground">{total} in total</p>;
  const href = (target: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
    query.set("page", String(target));
    return `?${query.toString()}`;
  };
  const disabled = "pointer-events-none opacity-50";
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">
        Page {page} of {totalPages} · {total} in total
      </p>
      <div className="flex gap-2">
        <Link
          href={href(page - 1)}
          aria-disabled={page <= 1}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), page <= 1 && disabled)}
        >
          Previous
        </Link>
        <Link
          href={href(page + 1)}
          aria-disabled={page >= totalPages}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), page >= totalPages && disabled)}
        >
          Next
        </Link>
      </div>
    </nav>
  );
}
