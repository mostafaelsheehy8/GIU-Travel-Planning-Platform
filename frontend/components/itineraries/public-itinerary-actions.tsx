"use client";

import { Copy, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-provider";
import { ReportButton } from "@/components/blog/report-button";
import { Spinner } from "@/components/shared/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { Role } from "@/lib/api/types";
import type { ItineraryDetail } from "@/lib/itineraries/types";

/**
 * ITN-21 on the public (ISR) page, so it checks the visitor in the browser:
 * the author gets Edit; a registered user gets Clone, which copies it into
 * their own private itinerary and opens the copy, and Report (GEN-09); a
 * guest is sent to login and back first (ACC-10); admins and moderators see
 * neither, because only users clone and report (the backend answers 403).
 */
export function PublicItineraryActions({ itineraryId, authorId }: { itineraryId: string; authorId: string | null }) {
  const { user, loading } = useAuth();
  const requireAuth = useRequireAuth();
  const router = useRouter();
  const [pending, setPending] = useState(false);

  if (loading) return null;
  if (user && user.id === authorId) {
    return (
      <Link href={`/account/itineraries/${itineraryId}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
        <Pencil aria-hidden />
        Edit
      </Link>
    );
  }
  if (user && user.role !== Role.USER) return null;

  async function clone() {
    setPending(true);
    try {
      const copy = await apiFetch<ItineraryDetail>(`/api/itineraries/${itineraryId}/clone`, { method: "POST" });
      toast.success("Cloned into your itineraries. It is private until you make it public.");
      router.push(`/account/itineraries/${copy.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <>
      {/* GEN-09: Member 8's report dialog; same audience as Clone (guests are sent to login). */}
      <ReportButton type="itinerary" id={itineraryId} />
      <Button size="sm" onClick={() => requireAuth(() => void clone())} disabled={pending}>
        {pending ? (
          <Spinner label="Cloning…" className="text-primary-foreground" />
        ) : (
          <>
            <Copy aria-hidden />
            Clone
          </>
        )}
      </Button>
    </>
  );
}
