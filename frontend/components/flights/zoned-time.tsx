import { formatDateTime } from "@/lib/format";
import type { ZonedTime as ZonedTimeValue } from "@/lib/flights/types";
import { cn } from "@/lib/utils";

/**
 * GEN-06: a flight time in its airport's local time, with the time zone.
 *
 * The API already sends the airport's wall-clock time (`local`, no offset).
 * `formatDateTime` reads a string with no offset as a local time and formats
 * it in the same zone, so the airport's clock time is shown unchanged,
 * whatever zone the server or browser is in. The `utc` instant goes in
 * `dateTime` for machines.
 * TODO(GEN-06): switch to formatDateTime(t.utc, t.timeZone) once Member 1
 * adds the optional timeZone argument to lib/format.ts.
 */
export function ZonedTime({
  value,
  airport,
  className,
}: {
  value: ZonedTimeValue;
  /** IATA code shown before the time, e.g. "CAI". */
  airport?: string;
  className?: string;
}) {
  return (
    <span className={cn("grid", className)}>
      <time dateTime={value.utc} className="font-medium tabular-nums">
        {airport && <span className="mr-1.5">{airport}</span>}
        {formatDateTime(value.local)}
      </time>
      <span className="text-xs text-muted-foreground">Local time · {value.timeZone}</span>
    </span>
  );
}
