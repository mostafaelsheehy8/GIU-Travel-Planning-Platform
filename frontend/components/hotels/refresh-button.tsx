"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Spinner } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";

/** Reloads the server data of the page, e.g. while a payment is being confirmed. */
export function RefreshButton({ label = "Refresh" }: { label?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
      {pending ? <Spinner label="Checking…" /> : label}
    </Button>
  );
}
