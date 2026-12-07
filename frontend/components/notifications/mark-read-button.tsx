"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

/** GEN-01: `PATCH /api/notifications/:id/read`, then re-renders the server page. */
export function MarkReadButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();

  async function markRead() {
    setBusy(true);
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: "PATCH" });
      startTransition(() => router.refresh());
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={() => void markRead()} disabled={busy || pending}>
      {busy || pending ? "Marking…" : "Mark as read"}
    </Button>
  );
}
