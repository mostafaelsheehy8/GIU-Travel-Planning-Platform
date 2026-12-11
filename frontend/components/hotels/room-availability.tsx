"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { addDays, formatDay, nightCount, todayInCairo } from "@/lib/hotels/dates";
import type { DateRange, Room } from "@/lib/hotels/types";
import { DateRangeAction, type NightRange } from "./date-range-action";

/** The longest block the API accepts (backend MAX_BLOCK_NIGHTS, audit #13). */
const MAX_BLOCK_NIGHTS = 365;

const describe = ({ startDate, endDate }: NightRange) => {
  const nights = nightCount(startDate, endDate);
  return `${formatDay(startDate)} to ${formatDay(addDays(endDate, -1))} (${nights} night${nights === 1 ? "" : "s"})`;
};

function RangeList({ ranges, empty, action }: {
  ranges: DateRange[];
  empty: string;
  action: (range: DateRange) => React.ReactNode;
}) {
  if (ranges.length === 0) {
    return <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <ul className="divide-y rounded-md border">
      {ranges.map((range) => (
        <li key={range.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <span>{describe(range)}</span>
          {action(range)}
        </li>
      ))}
    </ul>
  );
}

/**
 * HTL-04, HTL-05, HTL-06 on the room page: bookable date ranges and blocks.
 *
 * - Add bookable dates: POST …/availability. Ranges cannot overlap (409).
 * - Remove bookable dates (a whole range, or any nights): PATCH action
 *   removeRange; asks first; refused (409) for nights with a Confirmed
 *   reservation or an unexpired hold.
 * - Block dates: PATCH action block; asks first; refused (409) for nights
 *   with a reservation, a hold or another block.
 * - Unblock: PATCH action unblock; the nights can be booked again.
 *
 * Nights already past cannot be changed, so those parts show without buttons.
 */
export function RoomAvailability({ hotelId, room }: { hotelId: string; room: Room }) {
  const router = useRouter();
  const today = todayInCairo();
  const [unblocking, setUnblocking] = useState<string | null>(null);
  const path = `/api/hotels/${hotelId}/rooms/${room.id}/availability`;

  const send = (method: "POST" | "PATCH", json: object) => apiFetch(path, { method, json });

  async function unblock(block: DateRange) {
    setUnblocking(block.id);
    try {
      await send("PATCH", { action: "unblock", blockId: block.id });
      toast.success(`Unblocked ${describe(block)}.`);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUnblocking(null);
    }
  }

  return (
    <div className="grid gap-8">
      <section className="grid gap-3" aria-labelledby="bookable-heading">
        <h3 id="bookable-heading" className="font-medium">Bookable dates</h3>
        <RangeList
          ranges={room.availability}
          empty="No bookable dates: guests cannot book this room yet."
          action={(range) => {
            if (range.endDate <= today) return <span className="text-xs text-muted-foreground">Past</span>;
            // The API refuses past nights, so only the part from today on can be removed.
            const from = range.startDate < today ? today : range.startDate;
            const part = { startDate: from, endDate: range.endDate };
            return (
              <ConfirmDialog
                trigger="Remove"
                triggerClassName="h-8 text-sm"
                title="Remove these bookable dates?"
                description={`${describe(part)} will no longer be bookable. This is refused if a confirmed reservation or a reservation waiting for payment has any of these nights.`}
                confirmLabel="Remove dates"
                cancelLabel="Keep them"
                onConfirm={async () => {
                  await send("PATCH", { action: "removeRange", ...part });
                  toast.success("Bookable dates removed.");
                  router.refresh();
                }}
              />
            );
          }}
        />
        <div className="grid gap-2 rounded-md bg-muted/40 p-3">
          <p className="text-sm font-medium">Add bookable dates</p>
          <DateRangeAction
            idPrefix="add-range"
            submitLabel="Add dates"
            onSubmit={async (range) => {
              await send("POST", range);
              toast.success(`${describe(range)} added.`);
              router.refresh();
            }}
          />
        </div>
        {room.availability.length > 0 && (
          <div className="grid gap-2 rounded-md bg-muted/40 p-3">
            <p className="text-sm font-medium">Remove some bookable dates</p>
            <p className="text-xs text-muted-foreground">
              For example, the middle of a range: the range is split in two.
            </p>
            <DateRangeAction
              idPrefix="remove-range"
              submitLabel="Remove dates"
              confirm={{
                title: "Remove these bookable dates?",
                description: (range) =>
                  `${describe(range)} will no longer be bookable. This is refused if a confirmed reservation or a reservation waiting for payment has any of these nights.`,
                confirmLabel: "Remove dates",
              }}
              onSubmit={async (range) => {
                await send("PATCH", { action: "removeRange", ...range });
                toast.success("Bookable dates removed.");
                router.refresh();
              }}
            />
          </div>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="blocks-heading">
        <h3 id="blocks-heading" className="font-medium">Blocked dates</h3>
        <p className="text-sm text-muted-foreground">
          Blocked nights cannot be booked, for example during maintenance. Blocking does not change the
          bookable dates, so unblocking lets guests book those nights again.
        </p>
        <RangeList
          ranges={room.blocks}
          empty="No blocked dates."
          action={(block) => (
            <Button
              variant="outline"
              size="sm"
              disabled={unblocking === block.id}
              onClick={() => void unblock(block)}
              aria-label={`Unblock ${describe(block)}`}
            >
              {unblocking === block.id ? "Unblocking…" : "Unblock"}
            </Button>
          )}
        />
        <div className="grid gap-2 rounded-md bg-muted/40 p-3">
          <p className="text-sm font-medium">Block dates</p>
          <DateRangeAction
            idPrefix="block"
            submitLabel="Block dates"
            maxNights={MAX_BLOCK_NIGHTS}
            confirm={{
              title: "Block these dates?",
              description: (range) =>
                `Guests will not be able to book ${describe(range)}. This is refused if a reservation, a reservation waiting for payment or another block has any of these nights.`,
              confirmLabel: "Block dates",
            }}
            onSubmit={async (range) => {
              await send("PATCH", { action: "block", ...range });
              toast.success(`${describe(range)} blocked.`);
              router.refresh();
            }}
          />
        </div>
      </section>
    </div>
  );
}
