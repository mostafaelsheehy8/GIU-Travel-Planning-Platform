"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FieldError } from "@/components/forms/field-error";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { Role } from "@/lib/api/types";
import type { AdminAccount } from "@/lib/admin/types";
import { generateTemporaryPassword } from "@/lib/admin/temporary-password";

type Dialog = "suspend" | "reactivate" | "reset" | null;

/**
 * ACC-15/16 suspend and reactivate, ACC-07a temporary password. Admin
 * accounts are not managed here (the API refuses them too). Every action
 * asks first (GEN-03) and the list reloads after it.
 */
export function AccountActions({ account }: { account: AdminAccount }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [pending, setPending] = useState(false);
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  if (account.role === Role.ADMIN || account.status === "DEACTIVATED") return null;

  async function run(action: () => Promise<void>, done: string) {
    setPending(true);
    setFieldErrors({});
    try {
      await action();
      setDialog(null);
      toast.success(done);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.details.length) setFieldErrors(err.fieldErrors);
      else {
        setDialog(null);
        toast.error(errorMessage(err));
      }
    } finally {
      setPending(false);
    }
  }

  const suspend = () =>
    run(() => apiFetch(`/api/admin/accounts/${account.id}/suspend`, { method: "PATCH" }), `${account.name} is suspended.`);
  const reactivate = () =>
    run(() => apiFetch(`/api/admin/accounts/${account.id}/reactivate`, { method: "PATCH" }), `${account.name} is active again.`);
  const reset = () =>
    run(
      () => apiFetch(`/api/admin/users/${account.id}/reset-password`, { method: "POST", json: { temporaryPassword: password } }),
      `Temporary password set. ${account.name} must change it at the next login.`,
    );

  return (
    <div className="flex justify-end gap-2">
      {account.status === "ACTIVE" ? (
        <Button size="sm" variant="outline" onClick={() => setDialog("suspend")}>Suspend</Button>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setDialog("reactivate")}>Reactivate</Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => { setPassword(generateTemporaryPassword()); setDialog("reset"); }}>
        Reset password
      </Button>

      <AlertDialog open={dialog === "suspend" || dialog === "reactivate"} onOpenChange={(open) => !open && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dialog === "suspend" ? `Suspend ${account.name}?` : `Reactivate ${account.name}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {dialog === "suspend"
                ? "They are signed out now and cannot log in until reactivated. They get a notification. Their bookings are not changed."
                : "They can log in again, and they get a notification."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={dialog === "suspend" ? "destructive" : "default"}
              disabled={pending}
              onClick={() => void (dialog === "suspend" ? suspend() : reactivate())}
            >
              {pending ? "Saving…" : dialog === "suspend" ? "Suspend" : "Reactivate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dialog === "reset"} onOpenChange={(open) => !open && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Set a temporary password for {account.name}</AlertDialogTitle>
            <AlertDialogDescription>
              Their sessions end now. Give them this password yourself; they must replace it at the next login.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-2 text-left">
            <Label htmlFor={`temp-${account.id}`}>Temporary password</Label>
            <div className="flex gap-2">
              <Input id={`temp-${account.id}`} value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete="off" aria-describedby={`temp-${account.id}-error`} aria-invalid={!!fieldErrors.temporaryPassword} />
              <Button type="button" variant="outline" onClick={() => setPassword(generateTemporaryPassword())}>New</Button>
            </div>
            <FieldError id={`temp-${account.id}-error`} messages={fieldErrors.temporaryPassword} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={pending || !password} onClick={() => void reset()}>
              {pending ? "Saving…" : "Set password"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
