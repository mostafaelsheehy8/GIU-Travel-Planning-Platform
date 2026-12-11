"use client";

import { useState } from "react";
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
import { errorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

/**
 * The body the backend expects on a delete or cancel route (GEN-03).
 *
 *   await apiFetch(`/api/posts/${id}`, { method: "DELETE", json: CONFIRM_BODY });
 */
export const CONFIRM_BODY = { confirm: true } as const;

/**
 * GEN-03: asks before a destructive action (delete, cancel).
 *
 * `onConfirm` runs the request. While it runs the buttons are disabled; if it
 * throws, the dialog stays open and shows the API's message, so the user can
 * retry or cancel. On success the dialog closes.
 *
 * Give `trigger` for a button that opens it, or control it with `open` and
 * `onOpenChange` (e.g. from a table row's menu).
 */
export function ConfirmDialog({
  trigger,
  triggerClassName,
  open: controlledOpen,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  pendingLabel,
  cancelLabel = "Keep it",
  destructive = true,
  onConfirm,
}: {
  /** Content of the button that opens the dialog. Omit when controlled. */
  trigger?: React.ReactNode;
  triggerClassName?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  /** Shown on the confirm button while the request runs. Default: confirmLabel + "…". */
  pendingLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = controlledOpen ?? innerOpen;

  function setOpen(next: boolean) {
    if (pending) return;
    if (next) setError(null);
    setInnerOpen(next);
    onOpenChange?.(next);
  }

  async function confirm() {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      setPending(false);
      setInnerOpen(false);
      onOpenChange?.(false);
    } catch (err) {
      setError(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {trigger !== undefined && (
        <AlertDialogTrigger
          className={cn(buttonVariants({ variant: destructive ? "destructive" : "default" }), triggerClassName)}
        >
          {trigger}
        </AlertDialogTrigger>
      )}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            onClick={() => void confirm()}
            disabled={pending}
          >
            {pending ? (pendingLabel ?? `${confirmLabel}…`) : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
