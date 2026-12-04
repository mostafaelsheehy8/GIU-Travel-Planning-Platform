import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="mx-auto grid max-w-3xl gap-3 py-6" aria-busy="true" aria-label="Loading posts">
      <Skeleton className="h-9 w-40" />
      {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 w-full" />)}
    </div>
  );
}
