import Link from "next/link";
import { cn } from "@/lib/utils";

export type EditorTab = "days" | "budget" | "lookups";

/**
 * The editor's tabs. They are links (`?tab=budget`), so Back and reload keep
 * the tab and the server renders only the open tab's data. No new package.
 */
export function EditorTabs({ itineraryId, current }: { itineraryId: string; current: EditorTab }) {
  const tabs: { tab: EditorTab; label: string; href: string }[] = [
    { tab: "days", label: "Days", href: `/account/itineraries/${itineraryId}` },
    { tab: "budget", label: "Budget", href: `/account/itineraries/${itineraryId}?tab=budget` },
    { tab: "lookups", label: "Find hotels & flights", href: `/account/itineraries/${itineraryId}?tab=lookups` },
  ];
  return (
    <nav aria-label="Itinerary sections" className="flex gap-1 border-b">
      {tabs.map(({ tab, label, href }) => (
        <Link
          key={tab}
          href={href}
          aria-current={tab === current ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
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
