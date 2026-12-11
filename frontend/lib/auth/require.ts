import "server-only";

import { redirect } from "next/navigation";
import { currentPath, serverFetch } from "@/lib/api/server";
import type { CurrentUser, Role } from "@/lib/api/types";

/**
 * For a protected layout or page. Without a valid access cookie, serverFetch
 * goes to /auth/refresh: a live session continues (the access token lasts 15
 * minutes, the session 30 minutes idle, ACC-06), and a guest goes on to login
 * and comes back afterwards (ACC-10). A user who must change a temporary
 * password goes to that page first (ACC-07a, ACC-13); a wrong role sees
 * /forbidden. This only shapes the UI: the backend still authorizes every
 * request.
 *
 *   export default async function AdminLayout({ children }) {
 *     await requireUser([Role.ADMIN]);
 *     return children;
 *   }
 */
export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const path = await currentPath();
  const user = await serverFetch<CurrentUser>("/api/auth/me");
  if (user.mustChangePassword && !path.startsWith("/account/password")) {
    redirect("/account/password?required=1");
  }
  if (roles && !roles.includes(user.role)) redirect("/forbidden");
  return user;
}
