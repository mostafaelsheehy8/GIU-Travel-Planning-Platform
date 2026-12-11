"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

/** ACC-02: emails a new verification link; the previous one stops working. */
export function ResendVerificationButton({ size = "default" }: { size?: "default" | "sm" }) {
  const [pending, setPending] = useState(false);

  async function resend() {
    setPending(true);
    try {
      await apiFetch("/api/auth/resend-verification", { method: "POST" });
      toast.success("A new verification link is on its way.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Button variant="outline" size={size} onClick={() => void resend()} disabled={pending}>
      {pending ? "Sending…" : "Send a new link"}
    </Button>
  );
}
