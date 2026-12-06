import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server loads the reservation (GEN-16). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl py-6">
      <LoadingState rows={3} label="Loading your reservation" />
    </div>
  );
}
