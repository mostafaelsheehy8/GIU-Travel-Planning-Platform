import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addDays, formatDay, formatNightShort } from "@/lib/hotels/dates";
import type { NightStatus, RoomStatusRow } from "@/lib/hotels/types";
import { cn } from "@/lib/utils";

/** How each night looks. Colour is never the only signal: each has a letter. */
const LOOK: Record<string, { letter: string; label: string; className: string }> = {
  Available: { letter: "", label: "Available", className: "bg-emerald-500/15" },
  Booked: { letter: "B", label: "Booked", className: "bg-red-500/80 text-white" },
  Held: { letter: "H", label: "Held, waiting for payment", className: "bg-amber-400/80 text-black" },
  Blocked: { letter: "X", label: "Blocked", className: "bg-zinc-600 text-white" },
  "Not bookable": { letter: "–", label: "Not bookable", className: "bg-muted text-muted-foreground" },
};

function lookOf(night: NightStatus) {
  if (night.status === "Booked" && night.reservationStatus === "Pending Payment") return LOOK.Held;
  return LOOK[night.status];
}

function describe(night: NightStatus): string {
  const look = lookOf(night);
  if (night.status !== "Booked") return `${formatDay(night.date)}: ${look.label}`;
  const ref = night.reference ?? "no reference yet";
  return `${formatDay(night.date)}: ${look.label} (${ref}, ${night.reservationStatus})`;
}

export function StatusLegend() {
  return (
    <ul className="flex flex-wrap gap-4 text-sm" aria-label="Legend">
      {Object.values(LOOK).map((look) => (
        <li key={look.label} className="flex items-center gap-2">
          <span aria-hidden className={cn("grid size-6 place-items-center rounded text-xs font-semibold", look.className)}>
            {look.letter}
          </span>
          {look.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * HTL-08: rooms × nights. Each cell shows the night's status by colour and
 * letter, with the full status (and reservation reference) for screen
 * readers and on hover. Pure rendering, so it stays a Server Component.
 */
export function RoomStatusGrid({ rooms, nights }: { rooms: RoomStatusRow[]; nights: string[] }) {
  return (
    // relative: the cells' sr-only text is absolutely positioned; without a
    // positioned ancestor it escapes this scroll box and widens the page on phones.
    <div className="relative overflow-x-auto rounded-xl border">
      <table className="border-collapse text-xs">
        <caption className="sr-only">Status of each room for each night</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 min-w-36 bg-background p-2 text-left text-sm font-medium">
              Room
            </th>
            {nights.map((day) => {
              const label = formatNightShort(day);
              return (
                <th key={day} scope="col" className="min-w-9 p-1 text-center font-normal text-muted-foreground">
                  <abbr title={formatDay(day)} className="no-underline">
                    <span className="block">{label.weekday}</span>
                    <span className="block font-medium text-foreground">{label.day}</span>
                    <span className="block">{label.month}</span>
                  </abbr>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rooms.map((room) => (
            <tr key={room.roomId} className="border-t">
              <th scope="row" className="sticky left-0 z-10 bg-background p-2 text-left text-sm font-normal">
                <Link href={`/hotel-manage/rooms/${room.roomId}`} className="font-medium underline-offset-4 hover:underline">
                  {room.name}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {room.type}
                  {!room.isActive && " · Inactive"}
                </span>
              </th>
              {room.nights.map((night) => {
                const look = lookOf(night);
                return (
                  <td key={night.date} className="p-0.5">
                    <span
                      title={describe(night)}
                      className={cn("grid h-8 min-w-8 place-items-center rounded font-semibold", look.className)}
                    >
                      <span aria-hidden>{look.letter}</span>
                      <span className="sr-only">{describe(night)}</span>
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Stay {
  room: string;
  roomId: string;
  reference: string | null;
  status: string;
  first: string;
  last: string;
}

/** Consecutive Booked nights of the same reservation, joined into one stay. */
function staysOf(rooms: RoomStatusRow[]): Stay[] {
  const stays: Stay[] = [];
  for (const room of rooms) {
    let current: Stay | null = null;
    for (const night of room.nights) {
      const booked = night.status === "Booked";
      const same =
        current &&
        booked &&
        current.reference === (night.reference ?? null) &&
        current.status === night.reservationStatus &&
        addDays(current.last, 1) === night.date;
      if (same && current) {
        current.last = night.date;
      } else if (booked) {
        current = {
          room: room.name,
          roomId: room.roomId,
          reference: night.reference ?? null,
          status: night.reservationStatus ?? "Booked",
          first: night.date,
          last: night.date,
        };
        stays.push(current);
      } else {
        current = null;
      }
    }
  }
  return stays;
}

/** HTL-08: the reservation reference of each Booked stay in the grid, in words. */
export function BookedStays({ rooms }: { rooms: RoomStatusRow[] }) {
  const stays = staysOf(rooms);
  if (stays.length === 0) {
    return <p className="text-sm text-muted-foreground">No booked nights for these rooms in this period.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Room</TableHead>
            <TableHead>Reference</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Nights in this period</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {stays.map((stay) => (
            <TableRow key={`${stay.roomId}-${stay.first}`}>
              <TableCell className="font-medium">{stay.room}</TableCell>
              <TableCell>{stay.reference ?? <span className="text-muted-foreground">None until paid</span>}</TableCell>
              <TableCell>{stay.status === "Pending Payment" ? "Waiting for payment" : stay.status}</TableCell>
              <TableCell>
                {stay.first === stay.last ? formatDay(stay.first) : `${formatDay(stay.first)} to ${formatDay(stay.last)}`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
