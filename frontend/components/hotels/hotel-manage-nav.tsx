"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * The /hotel-manage area's section links (GEN-14). Member 4 owns this file;
 * Member 5's Reservations (HTL-22) and Reviews (HTL-26) pages are linked
 * here too. Ask Member 4 before adding a link.
 */
const LINKS = [
  { href: "/hotel-manage", label: "My hotel", exact: true },
  { href: "/hotel-manage/policies", label: "Policies" },
  { href: "/hotel-manage/rooms", label: "Rooms" },
  { href: "/hotel-manage/availability", label: "Availability" },
  { href: "/hotel-manage/reservations", label: "Reservations" },
  { href: "/hotel-manage/reviews", label: "Reviews" },
];

export function HotelManageNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Hotel management" className="-mx-1 flex gap-1 overflow-x-auto border-b pb-2">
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
