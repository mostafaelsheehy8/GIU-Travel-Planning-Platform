"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/components/forms/field-error";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { LIMITS, type ContentType } from "@/lib/blog/types";

/**
 * BLG-11 / GEN-09: report a post, comment, review or itinerary with a reason.
 * Guests go to login first. Hide it from the content's own author and from
 * admins and moderators: POST /api/reports is for travellers only.
 */
export function ReportButton({ type, id }: { type: ContentType; id: string }) {
  const requireAuth = useRequireAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  async function send() {
    setPending(true);
    setErrors({});
    try {
      await apiFetch("/api/reports", { method: "POST", json: { targetType: type, targetId: id, reason: reason.trim() } });
      toast.success("Thank you. Our team will review your report.");
      setOpen(false);
      setReason("");
    } catch (err) {
      if (err instanceof ApiError && err.details.length) setErrors(err.fieldErrors);
      else toast.error(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => requireAuth(() => setOpen(true))}>Report</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report this {type}</DialogTitle>
            <DialogDescription>Tell us what is wrong. An admin will look at it.</DialogDescription>
          </DialogHeader>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={LIMITS.report} rows={4} aria-label="Reason" aria-describedby="report-reason-error" />
          <p className="text-xs text-muted-foreground">{reason.length}/{LIMITS.report}</p>
          <FieldError id="report-reason-error" messages={errors.reason} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={pending || !reason.trim()} onClick={send}>{pending ? "Sending…" : "Send report"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
