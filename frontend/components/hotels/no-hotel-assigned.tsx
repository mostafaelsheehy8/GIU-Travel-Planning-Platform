import { ErrorState } from "@/components/shared/feedback";

/** Shown on /hotel-manage pages when the moderator has no hotel. */
export function NoHotelAssigned() {
  return (
    <ErrorState
      title="No hotel assigned"
      message="Your account is not linked to a hotel. Ask an administrator to assign one."
    />
  );
}
