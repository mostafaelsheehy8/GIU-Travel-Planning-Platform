import Link from "next/link";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const AREAS = [
  { href: "/flights", title: "Flights", text: "Search one-way and round-trip flights and book seats." },
  { href: "/hotels", title: "Hotels", text: "Find hotels by city and dates, and reserve one or more rooms." },
  { href: "/itineraries", title: "Itineraries", text: "Browse public trip plans, or build your own with a budget." },
  { href: "/blog", title: "Blog", text: "Read travel stories and share your own." },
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
          <Link key={area.href} href={area.href} className="rounded-xl focus-visible:outline-2">
            <Card className="h-full transition-colors hover:bg-muted/50">
              <CardHeader>
                <CardTitle>{area.title}</CardTitle>
                <CardDescription>{area.text}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </section>
    </div>
  );
}
