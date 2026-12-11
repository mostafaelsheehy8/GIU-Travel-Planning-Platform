"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { refreshBlogPost } from "@/lib/blog/revalidate";
import type { ContentType } from "@/lib/blog/types";
import { refreshPublicItinerary } from "@/lib/itineraries/revalidate";

type Action = "dismiss" | "hide" | "delete";
const COPY: Record<Action, { title: string; text: string; done: string; button: string }> = {
  dismiss: { title: "Dismiss this report?", text: "The content stays visible and the report is closed.", done: "Report dismissed.", button: "Dismiss" },
  hide: { title: "Hide this content?", text: "Only its author and admins will see it. The report is closed.", done: "Content hidden.", button: "Hide" },
  delete: { title: "Delete this content for good?", text: "This cannot be undone. The report is closed.", done: "Content deleted.", button: "Delete" },
};

/** GEN-09 dismiss, hide or delete the reported content; each asks first (GEN-03). */
export function ReportActions({ id, targetType, targetId }: { id: string; targetType: ContentType; targetId: string }) {
  const router = useRouter();
  const [action, setAction] = useState<Action | null>(null);
  const [pending, setPending] = useState(false);

  async function run() {
    if (!action) return;
    setPending(true);
    try {
      await apiFetch(`/api/admin/reports/${id}`, { method: "PATCH", json: { action } });
      // GEN-10: a hidden or deleted post or itinerary leaves the cached public pages now.
      if (action !== "dismiss" && targetType === "post") await refreshBlogPost(targetId);
      if (action !== "dismiss" && targetType === "itinerary") await refreshPublicItinerary(targetId);
      toast.success(COPY[action].done);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(false);
      setAction(null);
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="outline" onClick={() => setAction("dismiss")}>Dismiss</Button>
        <Button size="sm" variant="outline" onClick={() => setAction("hide")}>Hide</Button>
        <Button size="sm" variant="destructive" onClick={() => setAction("delete")}>Delete</Button>
      </div>
      <AlertDialog open={!!action} onOpenChange={(open) => !open && setAction(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{action && COPY[action].title}</AlertDialogTitle>
            <AlertDialogDescription>{action && COPY[action].text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={run}>{pending ? "Working…" : action && COPY[action].button}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
