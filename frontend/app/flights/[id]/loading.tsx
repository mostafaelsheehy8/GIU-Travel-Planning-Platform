import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server reads the flight (FLT-17, GEN-16). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-5xl py-6">
      <LoadingState rows={4} label="Loading flight" />
    </div>
  );
}
