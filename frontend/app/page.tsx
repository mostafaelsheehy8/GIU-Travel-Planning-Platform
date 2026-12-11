import { BedDouble, BookOpen, Map as MapIcon, Plane } from "lucide-react";
import { LinkCard } from "@/components/layout/link-card";

const AREAS = [
  { href: "/flights", title: "Flights", text: "Search one-way and round-trip flights and book seats.", icon: Plane },
  { href: "/hotels", title: "Hotels", text: "Find hotels by city and dates, and reserve one or more rooms.", icon: BedDouble },
  { href: "/itineraries", title: "Itineraries", text: "Browse public trip plans, or build your own with a budget.", icon: MapIcon },
  { href: "/blog", title: "Blog", text: "Read travel stories and share your own.", icon: BookOpen },
];

/** Static: the same for every visitor. */
export default function HomePage() {
  return (
    <div className="grid gap-8">
      <section className="grid gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Plan, book and share your trip</h1>
        <p className="max-w-2xl text-muted-foreground">
          Flights, hotels, day-by-day itineraries and a travel community in one place.
        </p>
      </section>
      <section className="grid gap-4 sm:grid-cols-2">
        {AREAS.map((area) => (
          <LinkCard key={area.href} {...area} />
        ))}
      </section>
    </div>
  );
}
