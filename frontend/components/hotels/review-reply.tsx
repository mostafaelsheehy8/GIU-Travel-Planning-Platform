"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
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
import { MAX_REVIEW_LENGTH, type ReviewReply } from "@/lib/hotels/booking";

/**
 * HTL-26 (Bonus): the hotel's one reply to a review. Any moderator of the
 * hotel may write, edit or delete it (Member 5's decision: it speaks for the
 * hotel). A blank reply is refused by the API; delete it instead.
 */
export function ReviewReplyEditor({ reviewId, reply }: { reviewId: string; reply: ReviewReply | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(reply?.text ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const url = `/api/reviews/${reviewId}/reply`;
  const fieldId = `reply-${reviewId}`;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiFetch(url, { method: reply ? "PATCH" : "POST", json: { text } });
      toast.success(reply ? "Reply updated." : "Reply posted.");
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  if (reply && !editing) {
    return (
      <div className="ml-3 grid gap-2 border-l-2 pl-3">
        <span className="text-sm font-medium">Your hotel&apos;s reply</span>
        <p className="whitespace-pre-line text-sm">{reply.text}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => { setText(reply.text); setEditing(true); }}>Edit reply</Button>
          <ConfirmDialog
            trigger="Delete reply"
            title="Delete this reply?"
            description="Guests will no longer see it under the review. You can write a new one."
            confirmLabel="Delete reply"
            pendingLabel="Deleting…"
            cancelLabel="Keep reply"
            onConfirm={async () => {
              await apiFetch(url, { method: "DELETE" });
              toast.success("Reply deleted.");
              setText("");
              router.refresh();
            }}
          />
        </div>
      </div>
    );
  }

  if (!reply && !editing) {
    return (
      <Button size="sm" variant="outline" className="w-fit" onClick={() => setEditing(true)}>
        Reply
      </Button>
    );
  }

  const messages = fieldMessages(error, "text");
  return (
    <form onSubmit={save} noValidate className="grid gap-2">
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>
      <Label htmlFor={fieldId}>{reply ? "Edit your reply" : "Your reply"}</Label>
      <Textarea
        id={fieldId} rows={3} maxLength={MAX_REVIEW_LENGTH} value={text} autoFocus
        aria-invalid={!!messages || undefined} aria-describedby={`${fieldId}-error ${fieldId}-count`}
        onChange={(e) => setText(e.target.value)}
      />
      <p id={`${fieldId}-count`} className="text-xs text-muted-foreground">{text.length} / {MAX_REVIEW_LENGTH}</p>
      <FieldErrors id={`${fieldId}-error`} messages={messages} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Spinner label="Saving…" /> : reply ? "Save reply" : "Post reply"}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { setEditing(false); setError(null); setText(reply?.text ?? ""); }}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
