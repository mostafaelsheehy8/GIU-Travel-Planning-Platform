import type { Metadata } from "next";
import { NewModeratorForm } from "./new-moderator-form";

export const metadata: Metadata = { title: "New moderator" };

/** ACC-13. The form is a Client Component (provider search as you type). */
export default function NewModeratorPage() {
  return (
    <div className="grid max-w-xl gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">New moderator</h1>
        <p className="text-sm text-muted-foreground">
          A moderator manages exactly one hotel or airline. They get an email invitation and must change the
          temporary password when they first log in.
        </p>
      </div>
      <NewModeratorForm />
    </div>
  );
}
