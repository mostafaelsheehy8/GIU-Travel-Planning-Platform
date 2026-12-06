/**
 * FLT-28 seat selection rules, kept free of React so they are easy to check.
 * A selection is the team's shape: `passenger` is the 0-based index in the
 * booking's passenger list (Member 3's `seats: [{ passenger, seat }]`).
 */
export interface SeatSelection {
  passenger: number;
  seat: string;
}

export type ToggleResult =
  | { ok: true; selected: SeatSelection[] }
  /** Every passenger up to maxSeats already has a seat. */
  | { ok: false; reason: "full" };

/**
 * Clicking a seat: a chosen seat is freed; a free seat goes to the first
 * passenger (0..maxSeats-1) without one. The list stays sorted by passenger.
 */
export function toggleSeat(selected: SeatSelection[], seat: string, maxSeats: number): ToggleResult {
  if (selected.some((s) => s.seat === seat)) {
    return { ok: true, selected: selected.filter((s) => s.seat !== seat) };
  }
  const taken = new Set(selected.map((s) => s.passenger));
  for (let passenger = 0; passenger < maxSeats; passenger++) {
    if (!taken.has(passenger)) {
      const next = [...selected, { passenger, seat }].sort((a, b) => a.passenger - b.passenger);
      return { ok: true, selected: next };
    }
  }
  return { ok: false, reason: "full" };
}

/** How many letters sit left of the aisle: A-C | D-F, A-B | C-D. */
export function aisleAfter(letters: string[]): number {
  return Math.ceil(letters.length / 2);
}
