import Link from "next/link";
import { Plane } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { buttonVariants } from "@/components/ui/button";

/** An unknown flight id, or a flight of another airline (GEN-04). */
export default function FlightNotFound() {
  return (
    <EmptyState
      icon={Plane}
      title="Flight not found"
      description="It does not exist, or it belongs to another airline."
      action={
        <Link href="/airline/flights" className={buttonVariants({ variant: "outline" })}>
          Back to your flights
        </Link>
      }
    />
  );
}
