"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * The /airline area's section links (GEN-14). Member 2 owns this file.
 * "Flights" is added with the flight management pages (FLT-03 to FLT-06).
 */
const LINKS = [
  { href: "/airline", label: "Overview", exact: true },
  { href: "/airline/profile", label: "Profile" },
  { href: "/airline/policies", label: "Policies" },
];

export function AirlineNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Airline management" className="-mx-1 flex gap-1 overflow-x-auto border-b pb-2">
      {LINKS.map((link) => {
        const active = link.exact ? pathname === link.href : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              active && "bg-muted font-medium text-foreground",
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
