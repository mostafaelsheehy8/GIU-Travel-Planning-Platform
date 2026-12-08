import { Clock, MapPin } from "lucide-react";
import { dayCountLabel, dayRange } from "@/lib/itineraries/format";
import { CATEGORY_LABELS, MODE_LABELS } from "@/lib/itineraries/labels";
import type {
  Activity,
  BudgetEntry,
  CityGroup,
  TransportCost,
} from "@/lib/itineraries/types";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/format";

/**
 * How an itinerary is shown, shared by the editor (with its buttons) and the
 * public page (read-only), so both always look the same. No hooks, so they
 * work in Server and Client Components.
 */

/** ITN-09: "Cairo · Days 1–2 · 2 days", then `children` (e.g. the subtotal). */
export function GroupHeading({
  group,
  cityName,
  children,
}: {
  group: Pick<
    CityGroup,
    "cityId" | "firstDayNumber" | "lastDayNumber" | "dayCount"
  >;
  cityName: Map<string, string>;
  children?: React.ReactNode;
}) {
  return (
    <h3 className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
      <MapPin aria-hidden className="size-4" />
      <span className="font-medium text-foreground">
        {cityName.get(group.cityId) ?? group.cityId}
      </span>
      <span aria-hidden>·</span>
      <span>{dayRange(group.firstDayNumber, group.lastDayNumber)}</span>
      <span aria-hidden>·</span>
      <span>{dayCountLabel(group.dayCount)}</span>
      {children}
    </h3>
  );
}

/** ITN-10, ITN-12: an activity with its time, cost and images; `actions` sits on the right. */
export function ActivityCard({
  activity,
  actions,
  largeImages = false,
}: {
  activity: Activity;
  actions?: React.ReactNode;
  /** The public page shows the images bigger, in a grid. */
  largeImages?: boolean;
}) {
  return (
    <li className="grid gap-2 rounded-lg bg-muted/50 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0 gap-0.5">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
            {activity.time && (
              <span className="inline-flex items-center gap-1 font-normal text-muted-foreground tabular-nums">
                <Clock aria-hidden className="size-3.5" />
                {activity.time}
              </span>
            )}
            <span className="break-words">{activity.name}</span>
          </p>
          <p className="text-sm whitespace-pre-line text-muted-foreground">
            {activity.description}
          </p>
          {activity.cost && (
            <p className="text-sm tabular-nums">
              {formatMoney(activity.cost.amount, activity.cost.currency)}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center">{actions}</div>}
      </div>
      {activity.images.length > 0 && (
        <ul
          className={
            largeImages
              ? "grid grid-cols-3 gap-1.5 sm:grid-cols-5"
              : "flex gap-1.5"
          }
          aria-label={`Images of ${activity.name}`}
        >
          {activity.images.map((image, i) => (
            <li key={image.id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the backend under /uploads */}
              <img
                src={image.url}
                alt={`${activity.name}, image ${i + 1}`}
                loading="lazy"
                className={cn(
                  "rounded-md object-cover",
                  largeImages ? "aspect-square w-full" : "size-14",
                )}
              />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** ITN-14, ITN-16: one cost of a day, as a row: what it is, then its amount and `actions`. */
export function CostRow({
  cost,
  cityName,
  actions,
}: {
  cost:
    | { kind: "entry"; entry: BudgetEntry }
    | { kind: "transport"; transport: TransportCost };
  cityName: Map<string, string>;
  actions?: React.ReactNode;
}) {
  const item = cost.kind === "entry" ? cost.entry : cost.transport;
  return (
    <li
      className={cn(
        "flex items-center justify-between gap-2 pl-3",
        actions ? "py-1 pr-1" : "py-1.5 pr-3",
      )}
    >
      <span className="min-w-0">
        {cost.kind === "entry" ? (
          CATEGORY_LABELS[cost.entry.category]
        ) : (
          <>
            {MODE_LABELS[cost.transport.mode]}{" "}
            <span className="text-muted-foreground">
              {transportRoute(cost.transport, cityName)}
            </span>
          </>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <span className={cn("tabular-nums", actions && "mr-1")}>
          {formatMoney(item.amount, item.currency)}
        </span>
        {actions}
      </span>
    </li>
  );
}

/** "Cairo → London" */
export function transportRoute(
  cost: Pick<TransportCost, "fromCityId" | "toCityId">,
  cityName: Map<string, string>,
): string {
  return `${cityName.get(cost.fromCityId) ?? cost.fromCityId} → ${cityName.get(cost.toCityId) ?? cost.toCityId}`;
}
