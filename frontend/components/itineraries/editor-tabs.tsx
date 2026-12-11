import Link from "next/link";
import { cn } from "@/lib/utils";

export type EditorTab = "days" | "budget" | "lookups" | "bookings";

/**
 * The editor's tabs. They are links (`?tab=budget`), so Back and reload keep
 * the tab and the server renders only the open tab's data. No new package.
 * The display currency chosen on the Budget tab (`?currency=`) is kept on
 * every tab, for the Days subtotals and the PDF (ITN-18, ITN-28).
 */
export function EditorTabs({
  itineraryId,
  current,
  currency,
}: {
  itineraryId: string;
  current: EditorTab;
  currency?: string;
}) {
  const href = (tab: EditorTab) => {
    const query = new URLSearchParams({
      ...(tab !== "days" && { tab }),
      ...(currency && { currency }),
    });
    return `/account/itineraries/${itineraryId}${query.size ? `?${query}` : ""}`;
  };
  const tabs: { tab: EditorTab; label: string; href: string }[] = [
    { tab: "days", label: "Days", href: href("days") },
    { tab: "budget", label: "Budget", href: href("budget") },
    { tab: "lookups", label: "Find hotels & flights", href: href("lookups") },
    { tab: "bookings", label: "Bookings", href: href("bookings") },
  ];
  return (
    // Four tabs can be wider than a phone, so the row scrolls sideways (never up and down).
    <nav
      aria-label="Itinerary sections"
      className="flex gap-1 overflow-x-auto overflow-y-hidden border-b"
    >
      {tabs.map(({ tab, label, href }) => (
        <Link
          key={tab}
          href={href}
          aria-current={tab === current ? "page" : undefined}
          className={cn(
            "shrink-0 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
            tab === current
              ? "border-foreground text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
