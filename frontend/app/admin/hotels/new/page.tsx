import type { Metadata } from "next";
import { HotelProfileForm } from "@/components/hotels/hotel-profile-form";

export const metadata: Metadata = { title: "New hotel" };

/**
 * HTL-01: an admin creates a hotel. The admin layout already allows only
 * admins (Dynamic SSR); the form is a Client Component because it loads the
 * city list as the country changes and shows the API's field errors.
 * Photos are added later by the hotel's moderator.
 */
export default function NewHotelPage() {
  return (
    <div className="grid max-w-xl gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">New hotel</h1>
        <p className="text-sm text-muted-foreground">
          Create the hotel first, then create the moderator who manages it. The moderator adds photos, rooms
          and policies.
        </p>
      </div>
      <HotelProfileForm />
    </div>
  );
}
