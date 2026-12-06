import type { Metadata } from "next";
import { MessageSquare, Star } from "lucide-react";
import { HotelManageNav } from "@/components/hotels/hotel-manage-nav";
import { NoHotelAssigned } from "@/components/hotels/no-hotel-assigned";
import { RatingSummary } from "@/components/hotels/rating";
import { ReviewReplyEditor } from "@/components/hotels/review-reply";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/feedback";
import { Pagination } from "@/components/shared/pagination";
import { serverFetch } from "@/lib/api/server";
import { formatDate } from "@/lib/format";
import type { HotelReviewsPage } from "@/lib/hotels/booking";
import { myHotelId } from "@/lib/hotels/my-hotel";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Hotel reviews" };

/**
 * HTL-26 (Bonus) with HTL-24's list: the guests' reviews of the moderator's
 * hotel, newest first, 10 per page, each with the hotel's reply. Dynamic
 * SSR: replies change as the moderators write them; the reply editor is a
 * Client Component that refreshes this page. Hidden reviews are not listed:
 * they cannot get a reply (Member 5's decision).
 */
export default async function HotelReviewsManagePage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const hotelId = await myHotelId();
  const { page } = await searchParams;

  let result: HotelReviewsPage | null = null;
  let failure: unknown = null;
  if (hotelId) {
    try {
      result = await serverFetch<HotelReviewsPage>(`/api/hotels/${hotelId}/reviews${page ? `?page=${encodeURIComponent(page)}` : ""}`);
    } catch (err) {
      failure = err;
    }
  }

  return (
    <div className="grid gap-6">
      <HotelManageNav />
      {!hotelId ? (
        <NoHotelAssigned />
      ) : (
        <>
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Reviews</h1>
            <p className="text-sm text-muted-foreground">Reply once to each review; your reply is shown under it on the hotel page.</p>
          </div>

          {failure !== null && <ErrorState title="Reviews could not be loaded" error={failure} />}

          {result && <RatingSummary averageRating={result.averageRating} ratingCount={result.ratingCount} />}

          {result && result.total === 0 && (
            <EmptyState icon={MessageSquare} title="No reviews yet" description="Guests can review their stay after check-out." />
          )}

          {result && result.total > 0 && (
            <>
              <ul className="grid gap-3">
                {result.data.map((review) => (
                  <li key={review.id} className="grid gap-2 rounded-xl border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{review.author.name}</span>
                      <span className="text-sm text-muted-foreground">{formatDate(review.createdAt)}</span>
                    </div>
                    <span role="img" aria-label={`${review.rating} out of 5`} className="inline-flex text-amber-500">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star key={n} aria-hidden className={cn("size-3.5", n <= review.rating ? "fill-current" : "opacity-30")} />
                      ))}
                    </span>
                    {review.text ? (
                      <p className="whitespace-pre-line text-sm">{review.text}</p>
                    ) : (
                      <p className="text-sm text-muted-foreground">Rating only, no written review.</p>
                    )}
                    <ReviewReplyEditor key={review.reply?.updatedAt ?? "none"} reviewId={review.id} reply={review.reply} />
                  </li>
                ))}
              </ul>
              <Pagination page={result} />
            </>
          )}
        </>
      )}
    </div>
  );
}
