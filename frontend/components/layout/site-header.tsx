"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PUBLIC_NAV, ROLE_NAV } from "@/lib/auth/roles";
import { cn } from "@/lib/utils";
import { UserMenu } from "./user-menu";

/** The link for this page or one under it, highlighted on desktop and mobile. */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The one navbar for every role. Links come from lib/auth/roles.ts. */
export function SiteHeader({ notifications }: { notifications?: React.ReactNode }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const links = [...PUBLIC_NAV, ...(user ? ROLE_NAV[user.role] : [])];

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
        <Link
          href="/"
          className="rounded-md font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          GIU Travel
        </Link>
        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 lg:flex">
          {links.map((link) => {
            const active = isActive(pathname, link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  active && "bg-muted",
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {loading ? (
            <Skeleton className="h-8 w-28" aria-label="Loading account" />
          ) : user ? (
            <>
              {notifications}
              <UserMenu />
            </>
          ) : (
            <>
              <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Log in
              </Link>
              <Link href="/register" className={buttonVariants({ size: "sm" })}>
                Sign up
              </Link>
            </>
          )}
        </div>
      </div>
      {/* Wraps instead of scrolling sideways, so every link is visible on a phone or tablet. The desktop row starts at lg: a traveller's 8 links overflow at md (GEN-14). */}
      <nav aria-label="Main mobile" className="flex flex-wrap gap-1 border-t px-4 py-2 lg:hidden">
        {links.map((link) => {
          const active = isActive(pathname, link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "shrink-0", active && "bg-muted")}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
