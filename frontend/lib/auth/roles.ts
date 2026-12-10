import { Role } from "@/lib/api/types";

export interface NavItem {
  href: string;
  label: string;
}

/** Links everyone sees, signed in or not. */
export const PUBLIC_NAV: NavItem[] = [
  { href: "/flights", label: "Flights" },
  { href: "/hotels", label: "Hotels" },
  { href: "/itineraries", label: "Itineraries" },
  { href: "/blog", label: "Blog" },
];

/** Extra links per role. Each area's owner fills in its pages. */
export const ROLE_NAV: Record<Role, NavItem[]> = {
  [Role.USER]: [
    { href: "/account/bookings", label: "My flights" },
    { href: "/account/reservations", label: "My reservations" },
    { href: "/account/itineraries", label: "My itineraries" },
    { href: "/account/posts", label: "My posts" },
  ],
  [Role.AIRLINE_MODERATOR]: [{ href: "/airline", label: "My airline" }],
  [Role.HOTEL_MODERATOR]: [{ href: "/hotel-manage", label: "My hotel" }],
  [Role.ADMIN]: [{ href: "/admin", label: "Admin" }],
};

/** Where to land after logging in. */
export function homeFor(role: Role): string {
  switch (role) {
    case Role.ADMIN:
      return "/admin";
    case Role.AIRLINE_MODERATOR:
      return "/airline";
    case Role.HOTEL_MODERATOR:
      return "/hotel-manage";
    default:
      return "/";
  }
}

/**
 * ACC-10: only same-site paths are followed after login, so `?next=` cannot
 * send someone to another website. Browsers read a backslash as "/" and drop
 * tabs and newlines, so those are refused, and so is a path that resolves to
 * "//host" ("/.//host"). Checked by roles.check.ts.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return null;
  if (/[\\\x00-\x1f]/.test(next)) return null;
  if (new URL(next, "http://localhost").pathname.startsWith("//")) return null;
  if (next.startsWith("/login") || next.startsWith("/auth/refresh")) return null;
  return next;
}

export function loginHref(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}
