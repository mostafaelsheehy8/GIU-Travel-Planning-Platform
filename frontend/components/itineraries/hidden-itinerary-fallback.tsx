"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { LoadingState } from "@/components/shared/feedback";
import { buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import type { City, PublicItineraryDetail } from "@/lib/itineraries/types";
import { PublicItineraryView } from "./public-itinerary-view";

type Loaded = { itinerary: PublicItineraryDetail; cities: City[] };

/**
 * GEN-10: the cached public page sends no cookies, so a hidden itinerary
 * comes back "not found". The backend still lets its author and admins read
 * it through the public route, so a signed-in visitor asks again with their
 * cookies here. Anyone else sees the same "not found" message as the site.
 */
export function HiddenItineraryFallback({ id }: { id: string }) {
  const { user, loading } = useAuth();
  const [result, setResult] = useState<Loaded | "missing" | null>(null);

  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;
    Promise.all([
      apiFetch<PublicItineraryDetail>(`/api/itineraries/public/${id}`),
      apiFetch<City[]>("/api/cities").catch(() => [] as City[]),
    ]).then(
      ([itinerary, cities]) => !cancelled && setResult({ itinerary, cities }),
      () => !cancelled && setResult("missing"),
    );
    return () => {
      cancelled = true;
    };
  }, [id, user, loading]);

  if (loading || (user && result === null)) {
    return <LoadingState rows={3} label="Loading the itinerary" className="mx-auto max-w-3xl" />;
  }
  if (result && result !== "missing") {
    return <PublicItineraryView itinerary={result.itinerary} cities={result.cities} />;
  }
  return (
    <div className="mx-auto grid max-w-md gap-4 text-center">
      <h1 className="text-2xl font-semibold">Itinerary not found</h1>
      <p className="text-muted-foreground">It may have been moved, made private or deleted.</p>
      <Link href="/itineraries" className={buttonVariants({ variant: "outline" })}>
        Browse public itineraries
      </Link>
    </div>
  );
}
