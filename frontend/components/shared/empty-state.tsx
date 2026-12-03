import { Inbox, type LucideIcon } from "lucide-react";
import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/**
 * GEN-04: a friendly message when a list or search has no results.
 * Works in Server and Client Components.
 *
 *   {page.total === 0 && (
 *     <EmptyState title="No flights found" description="Try other dates or airports."
 *       action={<Link href="/flights" className={buttonVariants({ variant: "outline" })}>Clear filters</Link>} />
 *   )}
 */
export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  icon?: LucideIcon;
  /** A button or link that helps the user move on (clear filters, create one). */
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-10 text-center sm:px-8",
        className,
      )}
    >
      <Icon aria-hidden className="size-10 text-muted-foreground" />
      <div className="grid gap-1">
        <p className="font-medium">{title}</p>
        {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** GEN-04 inside a table: one row spanning every column. */
export function EmptyTableRow({
  colSpan,
  children,
}: {
  colSpan: number;
  children: React.ReactNode;
}) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="py-10 text-center text-sm whitespace-normal text-muted-foreground">
        {children}
      </TableCell>
    </TableRow>
  );
}
