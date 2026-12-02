import { Suspense } from "react";
import { RefreshSession } from "./refresh-session";

/**
 * Reached when a page needs a session but the 15-minute access cookie is
 * missing or expired. Rotates the cookies with the refresh cookie (which the
 * browser only sends to /api/auth), then returns to the page; otherwise login.
 */
export default function RefreshPage() {
  return (
    <p className="text-center text-sm text-muted-foreground" role="status">
      <Suspense>
        <RefreshSession />
      </Suspense>
      Checking your session…
    </p>
  );
}
