import { ErrorState } from "@/components/shared/feedback";

/** Shown on /airline pages when the moderator's account has no airline. */
export function NoAirlineAssigned() {
  return (
    <ErrorState
      title="No airline assigned"
      message="Your account is not linked to an airline. Ask an administrator to assign one."
    />
  );
}
