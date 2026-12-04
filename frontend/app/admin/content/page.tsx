import type { Metadata } from "next";
import { ContentModeration } from "./content-moderation";

export const metadata: Metadata = { title: "Moderate content" };

/** GEN-10: hide or delete a post, comment, review or itinerary directly. Dynamic SSR shell + Client form. */
export default function ContentPage() {
  return (
    <div className="grid max-w-xl gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Moderate content</h1>
      <p className="text-sm text-muted-foreground">Use this when you already know which content must go. For reported content, use the Reports queue.</p>
      <ContentModeration />
    </div>
  );
}
