import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server loads the audit log (GEN-16). */
export default function Loading() {
  return <LoadingState rows={6} label="Loading the audit log" />;
}
