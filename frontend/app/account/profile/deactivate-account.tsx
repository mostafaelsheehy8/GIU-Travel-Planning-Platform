"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-provider";
import { FormAlert } from "@/components/forms/form-alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

/**
 * ACC-12: needs a confirmation (GEN-03). The API refuses (409) while the
 * account has upcoming confirmed bookings or a booking awaiting payment, and
 * its message says which.
 */
export function DeactivateAccount() {
  const router = useRouter();
  const { reload } = useAuth();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deactivate() {
    setPending(true);
    setError(null);
    try {
      await apiFetch("/api/users/me", { method: "DELETE", json: { confirm: true } });
      setOpen(false);
      await reload();
      toast.success("Your account is deactivated.");
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setOpen(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="grid gap-3 rounded-xl border border-destructive/30 p-5" aria-labelledby="deactivate-title">
      <h2 id="deactivate-title" className="text-lg font-semibold">Deactivate account</h2>
      <p className="text-sm text-muted-foreground">
        You will be signed out and cannot log in again. Your public posts and itineraries are hidden, and
        your comments and reviews show as “Deleted user”. You cannot do this while you have upcoming
        confirmed bookings or a booking waiting for payment.
      </p>
      <FormAlert>{error}</FormAlert>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogTrigger className={buttonVariants({ variant: "destructive" }) + " w-fit"}>
          Deactivate my account
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone from the website. You will be signed out now.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Keep my account</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void deactivate()} disabled={pending}>
              {pending ? "Deactivating…" : "Deactivate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
