import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A 1-5 rating as five stars, read out as "4 out of 5". Theme tokens only
 * (DESIGN.md section 1): filled stars use the text colour, empty ones are
 * muted, so it works in light and dark mode.
 */
export function Stars({ rating, size = "sm", className }: { rating: number; size?: "sm" | "md"; className?: string }) {
  return (
    <span role="img" aria-label={`${rating} out of 5`} className={cn("inline-flex", className)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon key={n} filled={n <= rating} size={size} />
      ))}
    </span>
  );
}

/** One star, filled or empty, for Stars and the review form's rating input. */
export function StarIcon({ filled, size = "sm" }: { filled: boolean; size?: "sm" | "md" | "lg" }) {
  return (
    <Star
      aria-hidden
      className={cn(
        size === "lg" ? "size-6" : size === "md" ? "size-5" : "size-3.5",
        filled ? "fill-current text-foreground" : "text-muted-foreground opacity-40",
      )}
    />
  );
}

/** A hotel's star class (1-5), e.g. ★★★★ for a 4-star hotel. */
export function StarClass({ stars, className }: { stars: number; className?: string }) {
  return (
    <span className={cn("inline-flex", className)} aria-label={`${stars}-star hotel`} role="img">
      {Array.from({ length: stars }, (_, i) => (
        <StarIcon key={i} filled />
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
      {/* Secondary, not primary: primary is kept for the page's main action. */}
      <span className="rounded-md bg-secondary px-1.5 py-0.5 font-semibold text-secondary-foreground">
        {averageRating.toFixed(1)}
      </span>
      <span className="text-muted-foreground">
        {ratingCount} {ratingCount === 1 ? "rating" : "ratings"}
      </span>
    </span>
  );
}
