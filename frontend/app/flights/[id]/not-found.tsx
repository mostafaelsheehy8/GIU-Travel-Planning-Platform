import Link from "next/link";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { buttonVariants } from "@/components/ui/button";

/** An unknown or malformed flight id (404 / 400 from the API). */
export default function FlightNotFound() {
  return (
    <div className="mx-auto max-w-5xl py-6">
      <EmptyState
        icon={SearchX}
        title="Flight not found"
        description="This flight does not exist or the link is wrong."
        action={<Link href="/flights" className={buttonVariants({ variant: "outline" })}>Search flights</Link>}
      />
    </div>
  );
}
