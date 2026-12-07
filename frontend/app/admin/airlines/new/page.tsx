import type { Metadata } from "next";
import { AirlineCreateForm } from "@/components/flights/airline-create-form";

export const metadata: Metadata = { title: "New airline" };

/**
 * FLT-01: an admin creates an airline. The admin layout already allows only
 * admins (Dynamic SSR); the form is a Client Component because it posts to
 * the API and shows its field errors. The logo and the baggage and
 * cancellation policies are added later by the airline's moderator.
 */
export default function NewAirlinePage() {
  return (
    <div className="grid max-w-xl gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">New airline</h1>
        <p className="text-sm text-muted-foreground">
          Create the airline first, then create the moderator who manages it. The moderator adds the logo,
          flights and policies.
        </p>
      </div>
      <AirlineCreateForm />
    </div>
  );
}
