import { LoadingState } from "@/components/shared/feedback";

export default function LoadingMyBookings() {
  return (
    <div className="mx-auto max-w-4xl py-6">
      <LoadingState rows={5} label="Loading your flight bookings" />
    </div>
  );
}
