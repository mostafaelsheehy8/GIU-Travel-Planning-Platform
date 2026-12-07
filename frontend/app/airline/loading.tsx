import { LoadingState } from "@/components/shared/feedback";

/** Shown while an /airline page loads the moderator's airline (GEN-16). */
export default function Loading() {
  return <LoadingState rows={3} label="Loading your airline" />;
}
