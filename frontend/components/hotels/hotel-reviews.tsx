"use client";

import { useState } from "react";
import { MessageSquare } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { ReportButton } from "@/components/blog/report-button";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { Pagination } from "@/components/shared/pagination";
import { apiFetch } from "@/lib/api/client";
import { Role } from "@/lib/api/types";
import { formatDate } from "@/lib/format";
import type { HotelReview, HotelReviewsPage } from "@/lib/hotels/booking";
import { RatingSummary, Stars } from "./rating";

function ReviewItem({ review }: { review: HotelReview }) {
  const { user } = useAuth();
  // GEN-09: travellers report other people's reviews (only USER may report,
  // so admins and moderators see no button); a guest is sent to login first.
  const canReport = (!user || user.role === Role.USER) && review.author.id !== user?.id;
  return (
    <li className="grid gap-2 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{review.author.name}</span>
        <span className="flex items-center gap-1 text-sm text-muted-foreground">
          {formatDate(review.createdAt)}
          {/* Member 8's shared report dialog, unchanged. */}
          {canReport && <ReportButton type="review" id={review.id} />}
        </span>
      </div>
      <Stars rating={review.rating} />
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
