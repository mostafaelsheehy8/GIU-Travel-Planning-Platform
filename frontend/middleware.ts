import { NextResponse, type NextRequest } from "next/server";

/** Areas that always need a session. Roles are checked in each area's layout. */
const PROTECTED = ["/account", "/admin", "/airline", "/hotel-manage"];

/**
 * 1. Passes the current path to Server Components as `x-pathname`, so they can
 *    send a guest to login and back (ACC-10).
 * 2. With no access cookie on a protected page, tries a cookie refresh first:
 *    the access token lasts 15 minutes, the session 30 minutes idle (ACC-06).
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const path = pathname + search;

  const needsSession = PROTECTED.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (needsSession && !request.cookies.has("access_token")) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/refresh";
    url.search = `?next=${encodeURIComponent(path)}`;
    return NextResponse.redirect(url);
  }

  const forwarded = new Headers(request.headers);
  forwarded.set("x-pathname", path);
  return NextResponse.next({ request: { headers: forwarded } });
}

export const config = {
  // Everything except the API proxy, uploads and Next.js internals.
  matcher: ["/((?!api|uploads|_next/static|_next/image|favicon.ico).*)"],
};
