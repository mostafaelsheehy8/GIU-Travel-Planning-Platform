import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";

/**
 * A GET form: filters go into the URL, so the server renders the filtered
 * list (Dynamic SSR) and the result can be bookmarked. Works without JS.
 */
export function FilterBar({ children, resetHref }: { children: React.ReactNode; resetHref: string }) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-muted/30 p-3">
      {children}
      <div className="flex gap-2">
        <Button type="submit" size="sm">Apply</Button>
        <Link href={resetHref} className={buttonVariants({ variant: "ghost", size: "sm" })}>Clear</Link>
      </div>
    </form>
  );
}

export function FilterField({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

/** Native select styled like the inputs; keeps GET forms simple. */
export const selectClass =
  "h-8 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const inputClass =
  "h-8 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
