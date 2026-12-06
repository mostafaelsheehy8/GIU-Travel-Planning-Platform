"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { HoldCountdown } from "./hold-countdown";

/**
 * FLT-22 / FLT-27: something waiting for payment, with its live countdown and
 * the way to pay. When the hold ends, the pay button is replaced by a note.
 */
export function PendingHold({
  holdExpiresAt,
  payUrl,
  payLabel = "Continue to payment",
  expiredText = "The seats were released. Book again to continue.",
}: {
  holdExpiresAt: string;
  payUrl: string;
  payLabel?: string;
  expiredText?: string;
}) {
  // HoldCountdown reports an ended hold on its first tick in the browser.
  const [expired, setExpired] = useState(false);
  const onExpire = useCallback(() => setExpired(true), []);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <HoldCountdown until={holdExpiresAt} onExpire={onExpire} />
      {expired ? (
        <span className="text-sm text-muted-foreground">{expiredText}</span>
      ) : (
        <Link href={payUrl} className={buttonVariants()}>
          {payLabel}
        </Link>
      )}
    </div>
  );
}
