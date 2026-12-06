import Link from "next/link";
import { Hotel } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { buttonVariants } from "@/components/ui/button";

/** A hotel id that does not exist (HTL-02: 404). */
export default function HotelNotFound() {
  return (
    <div className="mx-auto max-w-xl py-10">
      <EmptyState
        icon={Hotel}
        title="Hotel not found"
        description="This hotel does not exist or the link is wrong."
        action={
          <Link href="/hotels" className={buttonVariants({ variant: "outline" })}>
            Search hotels
          </Link>
        }
      />
    </div>
  );
}
