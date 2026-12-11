import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server runs the flight search (FLT-11, GEN-16). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-5xl py-6">
      <LoadingState rows={4} label="Searching flights" />
    </div>
  );
}
