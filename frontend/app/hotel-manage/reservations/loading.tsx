import { LoadingState } from "@/components/shared/feedback";

/** Shown while the server loads the hotel's reservations (GEN-16). */
export default function Loading() {
  return <LoadingState rows={5} label="Loading reservations" />;
}
