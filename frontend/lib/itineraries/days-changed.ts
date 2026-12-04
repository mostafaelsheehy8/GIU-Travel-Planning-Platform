import { toast } from "sonner";
import { ApiError } from "@/lib/api/errors";

/**
 * The backend answers 409 when the days changed since the page loaded them,
 * for example a day was moved in another tab (API-CONTRACTS.md section 7).
 * Then the latest version is loaded and the user tries again. Returns true
 * when it handled the error.
 */
export function handleDaysChanged(error: unknown, refresh: () => void): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  toast.error("The days changed in the meantime, so the latest version was loaded. Please try again.");
  refresh();
  return true;
}
