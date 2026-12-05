"use client";

import { FileDown } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

/**
 * "Five days in Egypt!" -> "five-days-in-egypt.pdf", the same rule as the
 * backend's pdfFileName (Content-Disposition), which apiFetch does not expose.
 */
function pdfFileName(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `${slug || "itinerary"}.pdf`;
}

/**
 * ITN-28 (Bonus): downloads the itinerary as a PDF, made by the backend. The
 * budget is in `currency` when given (the one chosen on the Budget tab), else
 * the backend's default. apiFetch sends the cookies and refreshes them once
 * if the session expired.
 */
export function DownloadPdfButton({
  itineraryId,
  title,
  currency,
}: {
  itineraryId: string;
  title: string;
  currency?: string;
}) {
  const [pending, setPending] = useState(false);

  async function download() {
    setPending(true);
    try {
      const query = currency ? `?currency=${encodeURIComponent(currency)}` : "";
      const pdf = await apiFetch<Blob>(
        `/api/itineraries/${itineraryId}/pdf${query}`,
      );
      const url = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = url;
      link.download = pdfFileName(title);
      link.click();
      // Give the browser a moment to start the download before freeing the file.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      toast.error(`The PDF could not be made. ${errorMessage(err)}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => void download()}
      disabled={pending}
    >
      {pending ? (
        <Spinner label="Making the PDF…" />
      ) : (
        <>
          <FileDown aria-hidden />
          Download PDF
        </>
      )}
    </Button>
  );
}
