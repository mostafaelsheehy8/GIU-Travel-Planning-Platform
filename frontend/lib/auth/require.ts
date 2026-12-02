import "server-only";

import { redirect } from "next/navigation";
import { currentPath, getCurrentUser } from "@/lib/api/server";
import type { CurrentUser, Role } from "@/lib/api/types";
import { loginHref } from "./roles";

/**
 * For the layout of a protected area. A guest goes to login and comes back
 * afterwards (ACC-10); a user who must change a temporary password goes to
 * that page first (ACC-07a, ACC-13); a wrong role sees /forbidden. This only
 * shapes the UI: the backend still authorizes every request.
 *
 *   export default async function AdminLayout({ children }) {
 *     await requireUser([Role.ADMIN]);
 *     return children;
 *   }
 */
export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const path = await currentPath();
  const user = await getCurrentUser();
  if (!user) redirect(loginHref(path));
  if (user.mustChangePassword && !path.startsWith("/account/password")) {
    redirect("/account/password?required=1");
  }
  if (roles && !roles.includes(user.role)) redirect("/forbidden");
  return user;
}
