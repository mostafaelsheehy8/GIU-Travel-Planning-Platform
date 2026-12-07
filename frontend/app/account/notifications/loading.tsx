import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server loads the notifications (GEN-16). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl py-6">
      <LoadingState rows={5} label="Loading your notifications" />
    </div>
  );
}
