"use client";

import { Button } from "@/components/ui/button";

/** Shown when a page throws, e.g. the API is down. Each area may add its own. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto grid max-w-md gap-4 text-center" role="alert">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground">{error.message || "The page could not be loaded."}</p>
      <Button onClick={reset} variant="outline">Try again</Button>
    </div>
  );
}
