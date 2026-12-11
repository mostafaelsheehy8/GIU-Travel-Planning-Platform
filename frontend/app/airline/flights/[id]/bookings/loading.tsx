import { LoadingState } from "@/components/shared/feedback";

export default function LoadingAirlineBookings() {
  return (
    <div className="mx-auto max-w-5xl py-6">
      <LoadingState rows={6} label="Loading flight bookings" />
    </div>
  );
}
