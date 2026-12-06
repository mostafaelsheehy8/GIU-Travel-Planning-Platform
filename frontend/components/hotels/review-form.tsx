"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { FormAlert } from "@/components/forms/form-alert";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Spinner } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { formatDate } from "@/lib/format";
import { MAX_REVIEW_LENGTH, type MyHotelReview } from "@/lib/hotels/booking";
import { cn } from "@/lib/utils";

/** A 1-5 rating as five radio buttons shown as stars. */
function RatingInput({ value, onChange, invalid }: { value: number; onChange: (v: number) => void; invalid?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Rating" aria-invalid={invalid || undefined} aria-describedby="rating-error" className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} out of 5`}
          onClick={() => onChange(n)}
          className="rounded p-0.5 text-amber-500 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Star aria-hidden className={cn("size-6", n <= value ? "fill-current" : "opacity-30")} />
        </button>
      ))}
    </div>
  );
}

/**
 * HTL-23: one rating (1-5) and an optional review per Completed stay. The
 * author can write it, edit it (unless an admin has hidden it) or delete it,
 * after which a new one can be written.
 */
export function ReviewSection({ reservationId, review }: { reservationId: string; review: MyHotelReview | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(review === null);
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [text, setText] = useState(review?.text ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const url = `/api/hotel-bookings/${reservationId}/review`;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (rating === 0) {
      setError(new Error("Choose a rating from 1 to 5 stars."));
      return;
    }
    setPending(true);
    setError(null);
    try {
      await apiFetch(url, { method: review ? "PATCH" : "POST", json: { rating, text } });
      toast.success(review ? "Your review is updated." : "Thank you for your review!");
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  if (review && !editing) {
    return (
      <div className="grid gap-2">
        <div className="flex gap-1 text-amber-500" role="img" aria-label={`${review.rating} out of 5`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} aria-hidden className={cn("size-5", n <= review.rating ? "fill-current" : "opacity-30")} />
          ))}
        </div>
        {review.text ? <p className="whitespace-pre-line text-sm">{review.text}</p> : <p className="text-sm text-muted-foreground">No written review.</p>}
        <p className="text-xs text-muted-foreground">Posted {formatDate(review.createdAt)}</p>
        {review.hidden && (
          <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-sm">
            An admin has hidden this review: only you and admins can see it, and it cannot be edited. You can still delete it.
          </p>
        )}
        {review.reply && (
          <div className="ml-3 grid gap-1 border-l-2 pl-3">
            <span className="text-sm font-medium">Response from the hotel</span>
            <p className="whitespace-pre-line text-sm">{review.reply.text}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {!review.hidden && (
            <Button variant="outline" onClick={() => setEditing(true)}>Edit review</Button>
          )}
          <ConfirmDialog
            trigger="Delete review"
            title="Delete your review?"
            description="It is removed from the hotel's page and its rating. You can write a new one afterwards."
            confirmLabel="Delete review"
            pendingLabel="Deleting…"
            cancelLabel="Keep review"
            onConfirm={async () => {
              // This route takes no body; the dialog is the confirmation (GEN-03).
              await apiFetch(url, { method: "DELETE" });
              toast.success("Your review is deleted.");
              setRating(0);
              setText("");
              setEditing(true);
              router.refresh();
            }}
          />
        </div>
      </div>
    );
  }

  const textErrors = fieldMessages(error, "text");
  const ratingErrors = fieldMessages(error, "rating");
  return (
    <form onSubmit={save} noValidate className="grid gap-3">
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Your rating</span>
        <RatingInput value={rating} onChange={setRating} invalid={!!ratingErrors} />
        <FieldErrors id="rating-error" messages={ratingErrors} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="review-text">Your review (optional)</Label>
        <Textarea
          id="review-text" rows={4} maxLength={MAX_REVIEW_LENGTH} value={text}
          aria-invalid={!!textErrors || undefined} aria-describedby="review-text-error review-text-count"
          onChange={(e) => setText(e.target.value)}
        />
        <p id="review-text-count" className="text-xs text-muted-foreground">{text.length} / {MAX_REVIEW_LENGTH}</p>
        <FieldErrors id="review-text-error" messages={textErrors} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner label="Saving…" /> : review ? "Save changes" : "Post review"}
        </Button>
        {review && (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => { setEditing(false); setError(null); setRating(review.rating); setText(review.text ?? ""); }}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
