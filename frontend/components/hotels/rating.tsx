import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/** A hotel's star class (1-5), e.g. ★★★★ for a 4-star hotel. */
export function StarClass({ stars, className }: { stars: number; className?: string }) {
  return (
    <span className={cn("inline-flex text-amber-500", className)} aria-label={`${stars}-star hotel`} role="img">
      {Array.from({ length: stars }, (_, i) => (
        <Star key={i} aria-hidden className="size-3.5 fill-current" />
      ))}
    </span>
  );
}

/** HTL-24: the average of visible reviews and how many there are. */
export function RatingSummary({
  averageRating,
  ratingCount,
  className,
}: {
  averageRating: number | null;
  ratingCount: number;
  className?: string;
}) {
  if (averageRating === null || ratingCount === 0) {
    return <span className={cn("text-sm text-muted-foreground", className)}>No ratings yet</span>;
  }
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm", className)}>
      <span className="rounded-md bg-primary px-1.5 py-0.5 font-semibold text-primary-foreground">
        {averageRating.toFixed(1)}
      </span>
      <span className="text-muted-foreground">
        {ratingCount} {ratingCount === 1 ? "rating" : "ratings"}
      </span>
    </span>
  );
}
