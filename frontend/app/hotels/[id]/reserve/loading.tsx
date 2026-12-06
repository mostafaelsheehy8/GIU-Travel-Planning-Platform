import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server checks the chosen rooms are still free (GEN-16). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl py-6">
      <LoadingState rows={3} label="Checking your rooms" />
    </div>
  );
}
