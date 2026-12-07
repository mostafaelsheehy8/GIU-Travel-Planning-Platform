import { LoadingState } from "@/components/shared/feedback";
import { Skeleton } from "@/components/ui/skeleton";

/** Shown while the server loads the hotel and its free rooms (GEN-16). */
export default function Loading() {
  return (
    <div className="mx-auto grid max-w-5xl gap-4 py-6">
      <Skeleton className="aspect-[3/1] w-full rounded-lg" />
      <LoadingState rows={3} label="Loading hotel" />
    </div>
  );
}
