import { formatDateTime } from "@/lib/format";
import type { ZonedTime as ZonedTimeValue } from "@/lib/flights/types";
import { cn } from "@/lib/utils";

/**
 * GEN-06: a flight time in its airport's local time, with the time zone.
 *
 * The API already sends the airport's wall-clock time (`local`, no offset).
 * `asLocal: true` shows it exactly as written, with no time zone conversion,
 * so CAI 10:00 stays 10:00 whatever zone the server or browser is in. The
 * zone name goes on its own line below instead of `showZone`. The `utc`
 * instant goes in `dateTime` for machines.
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
        {formatDateTime(value.local, { asLocal: true })}
      </time>
      <span className="text-xs text-muted-foreground">Local time · {value.timeZone}</span>
    </span>
  );
}
