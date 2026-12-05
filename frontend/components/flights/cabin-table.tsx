import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/format";
import { bookHref, seatsNeeded, type Passengers } from "@/lib/flights/query";
import { cabinLabel, type Cabin } from "@/lib/flights/types";
import { cn } from "@/lib/utils";
import { BookButton } from "./book-button";
import { SeatMapDialog } from "./seat-map-dialog";

function baggage(cabin: Cabin): string {
  const bags = cabin.freeBagsPerPassenger;
  if (bags === 0) return `No free checked bags · ${cabin.maxBagWeightKg} kg per bag`;
  return `${bags} ${bags === 1 ? "bag" : "bags"} × ${cabin.maxBagWeightKg} kg per passenger`;
}

/**
 * FLT-17: every cabin with its price, seats remaining and free baggage, and a
 * Book button per cabin (FLT-11 "select a flight and cabin category to
 * continue"). The cabin the user searched for is marked. "View seats" opens
 * the cabin's read-only seat map (FLT-28), in any flight status.
 *
 * `bookable` is false for a Cancelled or Departed flight or a deactivated
 * airline (FLT-30, ACC-15): the reason is shown by the page, and no Book
 * button is offered. A cabin without enough seats for the passengers says so
 * instead of offering one. The backend checks all of this again.
 */
export function CabinTable({
  flightId,
  flightNumber,
  cabins,
  passengers,
  requestedClass,
  bookable,
}: {
  flightId: string;
  flightNumber: string;
  cabins: Cabin[];
  passengers: Passengers;
  requestedClass?: string;
  bookable: boolean;
}) {
  const needed = seatsNeeded(passengers);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Cabin</TableHead>
          <TableHead className="text-right">Price per seat</TableHead>
          <TableHead className="text-right">Seats left</TableHead>
          <TableHead>Free baggage</TableHead>
          <TableHead><span className="sr-only">Seat map</span></TableHead>
          {bookable && <TableHead className="text-right"><span className="sr-only">Book</span></TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {cabins.map((cabin) => {
          const requested = cabin.class === requestedClass;
          const enough = cabin.seatsAvailable >= needed;
          return (
            <TableRow key={cabin.id} className={cn(requested && "bg-muted/50")}>
              <TableCell className="font-medium">
                <span className="flex items-center gap-2">
                  {cabinLabel(cabin.class)}
                  {requested && <Badge variant="secondary">Your search</Badge>}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(cabin.price, cabin.currency)}</TableCell>
              <TableCell className="text-right tabular-nums">{cabin.seatsAvailable}</TableCell>
              <TableCell className="whitespace-normal">{baggage(cabin)}</TableCell>
              <TableCell>
                <SeatMapDialog
                  flightId={flightId}
                  cabinId={cabin.id}
                  cabinClass={cabin.class}
                  flightNumber={flightNumber}
                />
              </TableCell>
              {bookable && (
                <TableCell className="text-right">
                  {enough ? (
                    <BookButton
                      href={bookHref({ flightId, cabinId: cabin.id, passengers })}
                      label={`Book ${cabinLabel(cabin.class)}`}
                    />
                  ) : (
                    <span className="text-sm whitespace-normal text-muted-foreground">
                      {cabin.seatsAvailable === 0 ? "Sold out" : `Not enough seats for ${needed}`}
                    </span>
                  )}
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
