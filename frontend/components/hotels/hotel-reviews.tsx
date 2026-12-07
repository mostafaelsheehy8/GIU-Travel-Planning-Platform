"use client";

import { useState } from "react";
import { MessageSquare, Star } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { Pagination } from "@/components/shared/pagination";
import { apiFetch } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import type { HotelReview, HotelReviewsPage } from "@/lib/hotels/booking";
import { RatingSummary } from "./rating";

/** A 1-5 rating as stars, read out as "4 out of 5". */
function ReviewStars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={`${rating} out of 5`} className="inline-flex text-amber-500">
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} aria-hidden className={`size-3.5 ${i < rating ? "fill-current" : "opacity-30"}`} />
      ))}
    </span>
  );
}

function ReviewItem({ review }: { review: HotelReview }) {
  return (
    <li className="grid gap-2 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{review.author.name}</span>
        <span className="text-sm text-muted-foreground">{formatDate(review.createdAt)}</span>
      </div>
      <ReviewStars rating={review.rating} />
      {review.hidden && (
        <p className="text-xs text-muted-foreground">Hidden by an admin: only its author and admins can see it.</p>
      )}
      {review.text && <p className="text-sm whitespace-pre-line">{review.text}</p>}
      {review.reply && (
        // HTL-26: the hotel's reply, under the review.
        <div className="ml-3 grid gap-1 border-l-2 pl-3">
          <span className="text-sm font-medium">Response from the hotel</span>
          <p className="text-sm whitespace-pre-line">{review.reply.text}</p>
        </div>
      )}
    </li>
  );
}

/**
 * HTL-24: the hotel's average rating, number of ratings and reviews, newest
 * first, 10 per page. The first page comes from the server; the others are
 * fetched here so the rest of the page stays as it is.
 */
export function HotelReviews({ hotelId, initial }: { hotelId: string; initial: HotelReviewsPage }) {
  const [page, setPage] = useState<HotelReviewsPage>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function load(target: number) {
    setLoading(true);
    setError(null);
    try {
      setPage(await apiFetch<HotelReviewsPage>(`/api/hotels/${hotelId}/reviews?page=${target}`));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid gap-3">
      <RatingSummary averageRating={page.averageRating} ratingCount={page.ratingCount} />
      {error !== null && <ErrorState title="Reviews could not be loaded" error={error} onRetry={() => void load(page.page)} />}
      {page.total === 0 ? (
        <EmptyState icon={MessageSquare} title="No reviews yet" description="Guests can review a stay after check-out." />
      ) : loading ? (
        <LoadingState rows={2} label="Loading reviews" />
      ) : (
        <ul className="grid gap-3">
          {page.data.map((review) => (
            <ReviewItem key={review.id} review={review} />
          ))}
        </ul>
      )}
      {page.total > 0 && <Pagination page={page} onPageChange={(p) => void load(p)} />}
    </div>
  );
}
