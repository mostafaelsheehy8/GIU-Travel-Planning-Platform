import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server loads the reservations (GEN-16). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-4xl py-6">
      <LoadingState rows={4} label="Loading your reservations" />
    </div>
  );
}
