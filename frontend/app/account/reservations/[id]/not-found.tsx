import Link from "next/link";
import { BedDouble } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { buttonVariants } from "@/components/ui/button";

/** Not found, another user's, or a hold that expired without payment (HTL-20). */
export default function ReservationNotFound() {
  return (
    <div className="mx-auto max-w-xl py-10">
      <EmptyState
        icon={BedDouble}
        title="Reservation not found"
        description="It does not exist, is not yours, or its 10-minute hold ended without payment."
        action={
          <Link href="/account/reservations" className={buttonVariants({ variant: "outline" })}>
            My reservations
          </Link>
        }
      />
    </div>
  );
}
