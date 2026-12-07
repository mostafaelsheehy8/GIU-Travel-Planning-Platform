import { LoadingState } from "@/components/shared/feedback";

export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl py-6">
      <LoadingState rows={5} label="Loading the itinerary" />
    </div>
  );
}
