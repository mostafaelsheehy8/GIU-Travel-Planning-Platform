import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server loads the hotel's reviews (GEN-16). */
export default function Loading() {
  return <LoadingState rows={4} label="Loading reviews" />;
}
