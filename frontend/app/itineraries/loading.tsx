import { LoadingState } from "@/components/shared/feedback";

export default function Loading() {
  return (
    <div className="mx-auto max-w-4xl py-6">
      <LoadingState rows={4} label="Loading itineraries" />
    </div>
  );
}
