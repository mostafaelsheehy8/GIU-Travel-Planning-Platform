import { LoadingState } from "@/components/shared/feedback";

/** Shown while a /airline/flights page loads (GEN-16). */
export default function Loading() {
  return <LoadingState rows={5} label="Loading your flights" />;
}
