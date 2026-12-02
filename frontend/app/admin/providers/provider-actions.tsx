"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { AdminProvider } from "@/lib/admin/types";

/** ACC-15, with a confirmation (GEN-03). */
export function ProviderActions({ provider }: { provider: AdminProvider }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const deactivate = provider.isActive;
  const noun = provider.type === "hotel" ? "hotel" : "airline";

  async function confirm() {
    setPending(true);
    try {
      await apiFetch(`/api/admin/providers/${provider.type}/${provider.id}/${deactivate ? "deactivate" : "reactivate"}`, {
        method: "PATCH",
      });
      setOpen(false);
      toast.success(`${provider.name} is ${deactivate ? "deactivated" : "active again"}.`);
      router.refresh();
    } catch (err) {
      setOpen(false);
      toast.error(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {deactivate ? "Deactivate" : "Reactivate"}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deactivate ? `Deactivate ${provider.name}?` : `Reactivate ${provider.name}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {deactivate
                ? `The ${noun} disappears from search and takes no new bookings. Existing confirmed bookings stay valid, and their customers and the ${noun}'s moderators are notified. Its moderators can still log in.`
                : `The ${noun} appears in search again and can take bookings. Its moderators are notified.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant={deactivate ? "destructive" : "default"} disabled={pending} onClick={() => void confirm()}>
              {pending ? "Saving…" : deactivate ? "Deactivate" : "Reactivate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
