"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { describeNotification } from "./describe";
import type { AppNotification, NotificationsPage, UnreadCount } from "./types";

/** How often the unread count is refreshed while the tab is visible. */
const POLL_MS = 60_000;

/**
 * GEN-01: the header bell. Shows the unread count; opening it lists the
 * latest notifications (one page, 10) and marks the unread ones as read.
 * They stay highlighted until the menu closes, so the user sees what was new.
 *
 * Member 1's SiteHeader has a `notifications` slot for it:
 *   <SiteHeader notifications={<NotificationsBell />} />
 */
export function NotificationsBell() {
  const { user } = useAuth();
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshCount = useCallback(async () => {
    try {
      const { count } = await apiFetch<UnreadCount>("/api/notifications/unread-count");
      setCount(count);
    } catch {
      // Keep the last count; the bell must never break the header.
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void refreshCount();
    const tick = () => {
      if (document.visibilityState === "visible") void refreshCount();
    };
    const timer = window.setInterval(tick, POLL_MS);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [user, refreshCount]);

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    let page: NotificationsPage;
    try {
      page = await apiFetch<NotificationsPage>("/api/notifications?page=1");
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    setItems(page.data);

    // Mark what the user is now looking at as read (GEN-01 "mark as read").
    const unread = page.data.filter((n) => !n.read);
    const results = await Promise.allSettled(
      unread.map((n) => apiFetch(`/api/notifications/${n.id}/read`, { method: "PATCH" })),
    );
    const marked = results.filter((r) => r.status === "fulfilled").length;
    if (marked > 0) setCount((c) => Math.max(0, c - marked));
  }, []);

  if (!user) return null;

  const label = count > 0 ? `Notifications, ${count} unread` : "Notifications";

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) void load();
        else void refreshCount();
      }}
    >
      <DropdownMenuTrigger
        aria-label={label}
        className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "relative")}
      >
        <Bell aria-hidden className="size-4" />
        {count > 0 && (
          <span
            aria-hidden
            className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-white"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="px-3 py-2 text-sm font-medium">Notifications</div>
        <DropdownMenuSeparator className="m-0" />
        <div className="max-h-96 overflow-y-auto" aria-live="polite">
          {items === null && !error && (
            <p role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">
              Loading…
            </p>
          )}
          {error && (
            <div role="alert" className="grid gap-2 px-3 py-4 text-sm">
              <p className="text-destructive">{error}</p>
              <button
                type="button"
                className="justify-self-start text-primary underline-offset-4 hover:underline"
                onClick={() => void load()}
              >
                Try again
              </button>
            </div>
          )}
          {items?.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              No notifications yet. Booking and account updates will show here.
            </p>
          )}
          {items?.map((n) => {
            const view = describeNotification(n);
            const content = (
              <div className="grid gap-0.5">
                <span className="flex items-center gap-2 font-medium">
                  {!n.read && <span aria-hidden className="size-2 shrink-0 rounded-full bg-primary" />}
                  {view.title}
                  {!n.read && <span className="sr-only">(new)</span>}
                </span>
                <span className="line-clamp-2 text-xs text-muted-foreground">{view.body}</span>
                <span className="text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</span>
              </div>
            );
            const itemClass = cn("items-start rounded-none px-3 py-2", !n.read && "bg-muted/60");
            return view.href ? (
              <DropdownMenuItem key={n.id} className={itemClass} render={<Link href={view.href} />}>
                {content}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem key={n.id} className={itemClass}>
                {content}
              </DropdownMenuItem>
            );
          })}
        </div>
        <DropdownMenuSeparator className="m-0" />
        <DropdownMenuItem
          className="justify-center rounded-none py-2 text-sm"
          render={<Link href="/account/notifications" />}
        >
          See all notifications
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
