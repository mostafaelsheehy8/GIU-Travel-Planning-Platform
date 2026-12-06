"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cabinLabel, type CabinClass } from "@/lib/flights/types";
import { SeatMap } from "./seat-map";

/**
 * FLT-28 (bonus): a read-only look at one cabin's seats from the flight
 * details page. The map is fetched only when the dialog opens, so the page
 * itself stays a fast server render. Choosing seats happens on Member 3's
 * booking page, with the same SeatMap and `selectable`.
 */
export function SeatMapDialog({
  flightId,
  cabinId,
  cabinClass,
  flightNumber,
}: {
  flightId: string;
  cabinId: string;
  cabinClass: CabinClass;
  flightNumber: string;
}) {
  const [open, setOpen] = useState(false);
  const cabin = cabinLabel(cabinClass);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label={`View seats in ${cabin}`}
      >
        View seats
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{cabin} seats · Flight {flightNumber}</DialogTitle>
            <DialogDescription>
              You choose seats when you book. A free seat here can still be taken before you book.
            </DialogDescription>
          </DialogHeader>
          {open && <SeatMap flightId={flightId} cabinId={cabinId} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
