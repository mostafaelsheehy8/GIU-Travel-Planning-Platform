import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server reads the flights for the booking form. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl py-6">
      <LoadingState rows={4} label="Loading booking form" />
    </div>
  );
}
