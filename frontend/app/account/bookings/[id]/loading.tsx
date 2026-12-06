import { LoadingState } from "@/components/shared/feedback";

export default function LoadingFlightBooking() {
  return (
    <div className="mx-auto max-w-4xl py-6">
      <LoadingState rows={6} label="Loading flight booking details" />
    </div>
  );
}
