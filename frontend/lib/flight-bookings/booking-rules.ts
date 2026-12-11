/**
 * Booking form rules (FLT-12b, FLT-19, FLT-21), the same as the backend's
 * `passenger-validation.service.ts`, so the form can warn before anything is
 * held. The backend still checks everything again; its answer wins.
 * No imports, so the rules can be tested on their own.
 */

export type PassengerType = "adult" | "child" | "infant";

/** What the user types for one passenger. Numbers stay strings until checked. */
export interface PassengerDraft {
  /** The type this slot was opened for, from the URL counts. */
  type: PassengerType;
  fullName: string;
  /** "YYYY-MM-DD" from <input type="date">. */
  dateOfBirth: string;
  passportOrIdNumber: string;
  baggageBags: string;
  baggageWeightKg: string;
}

/** The outbound flight's policy, which the backend uses for every leg. */
export interface BaggageRules {
  freeBags: number;
  maxWeightKg: number;
  /** Per extra bag, in cents. */
  extraBagPrice: number;
  maxExtraBags: number;
}

export interface PassengerCounts {
  adults: number;
  children: number;
  infants: number;
}

export const TYPE_LABEL: Record<PassengerType, string> = {
  adult: "Adult (12+)",
  child: "Child (2-11)",
  infant: "Infant (under 2)",
};

/** Full years between a date of birth and `now`, in UTC like the backend. */
export function ageAt(dateOfBirth: Date, now: Date): number {
  let age = now.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const month = now.getUTCMonth() - dateOfBirth.getUTCMonth();
  if (month < 0 || (month === 0 && now.getUTCDate() < dateOfBirth.getUTCDate())) {
    age -= 1;
  }
  return age;
}

/** FLT-12b: adult 12+, child 2-11, infant under 2, on the booking date. */
export function typeAt(dateOfBirth: Date, now: Date): PassengerType {
  const age = ageAt(dateOfBirth, now);
  if (age < 2) return "infant";
  if (age < 12) return "child";
  return "adult";
}

/** "YYYY-MM-DD" as a UTC date, or null when it is not a real date. */
export function parseDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  return date.getUTCMonth() === +match[2] - 1 ? date : null;
}

/** Whole numbers only; "" counts as 0 (the fields are optional). */
function wholeNumber(value: string): number | null {
  const text = value.trim();
  if (text === "") return 0;
  return /^\d+$/.test(text) ? Number(text) : null;
}

/** Slots in the order the API and the seat map use: adults, children, infants. */
export function emptyPassengers(counts: PassengerCounts): PassengerDraft[] {
  const slot = (type: PassengerType): PassengerDraft => ({
    type,
    fullName: "",
    dateOfBirth: "",
    passportOrIdNumber: "",
    baggageBags: "",
    baggageWeightKg: "",
  });
  return [
    ...Array.from({ length: counts.adults }, () => slot("adult")),
    ...Array.from({ length: counts.children }, () => slot("child")),
    ...Array.from({ length: counts.infants }, () => slot("infant")),
  ];
}

/** Adults and children have a seat; infants sit on a lap. */
export function seatedCount(passengers: Pick<PassengerDraft, "type">[]): number {
  return passengers.filter((p) => p.type !== "infant").length;
}

/** GEN-02: messages per field, keyed like the API's details ("passengers.0.fullName"). */
export type FieldMessages = Record<string, string[]>;

/** Checks every passenger as the backend will. Empty when the form is valid. */
export function validatePassengers(
  passengers: PassengerDraft[],
  rules: BaggageRules,
  now: Date,
): FieldMessages {
  const errors: FieldMessages = {};
  const add = (field: string, message: string) => {
    (errors[field] ??= []).push(message);
  };
  const maxBags = rules.freeBags + rules.maxExtraBags;

  passengers.forEach((p, index) => {
    const field = (name: string) => `passengers.${index}.${name}`;
    if (!p.fullName.trim()) add(field("fullName"), "Enter the passenger's full name.");
    if (!p.passportOrIdNumber.trim()) {
      add(field("passportOrIdNumber"), "Enter the passport or ID number.");
    }

    const dob = parseDay(p.dateOfBirth);
    if (!p.dateOfBirth) {
      add(field("dateOfBirth"), "Enter the date of birth.");
    } else if (!dob || dob.getTime() > now.getTime()) {
      add(field("dateOfBirth"), "Enter a real date of birth that is not in the future.");
    } else if (typeAt(dob, now) !== p.type) {
      add(
        field("dateOfBirth"),
        `This date of birth makes the passenger ${article(typeAt(dob, now))} ${TYPE_LABEL[typeAt(dob, now)].toLowerCase()}, but this place is for ${article(p.type)} ${TYPE_LABEL[p.type].toLowerCase()}. Change the date or the passenger numbers.`,
      );
    }

    const bags = wholeNumber(p.baggageBags);
    const weight = wholeNumber(p.baggageWeightKg);
    if (bags === null) {
      add(field("baggageBags"), "Enter a whole number of bags.");
    } else if (bags > maxBags) {
      add(field("baggageBags"), `At most ${maxBags} bag(s) per passenger.`);
    }
    if (weight === null) {
      add(field("baggageWeightKg"), "Enter the total weight in whole kg.");
    } else if (bags !== null && weight > bags * rules.maxWeightKg) {
      add(
        field("baggageWeightKg"),
        bags === 0
          ? "Add a bag before adding weight."
          : `At most ${bags * rules.maxWeightKg} kg for ${bags} bag(s) (${rules.maxWeightKg} kg each).`,
      );
    }
  });

  const adults = passengers.filter((p) => p.type === "adult").length;
  const infants = passengers.filter((p) => p.type === "infant").length;
  if (adults === 0) add("passengers", "A booking needs at least one adult.");
  if (infants > adults) add("passengers", "There cannot be more infants than adults.");
  return errors;
}

function article(type: PassengerType): string {
  return type === "adult" || type === "infant" ? "an" : "a";
}

/** FLT-21: one leg's price lines, in cents. */
export interface LegEstimate {
  flightNumber: string;
  fares: { label: string; count: number; each: number }[];
  baggageFee: number;
  total: number;
}

/**
 * The backend's pricing: adults and children pay the cabin fare, infants 10%
 * (rounded), plus each extra bag beyond the free ones. A round trip prices
 * each leg with its own fare and charges baggage on both legs.
 */
export function estimateLeg(
  passengers: PassengerDraft[],
  flightNumber: string,
  cabinFare: number,
  rules: BaggageRules,
): LegEstimate {
  const count = (type: PassengerType) => passengers.filter((p) => p.type === type).length;
  const infantFare = Math.round(cabinFare * 0.1);
  const fares = [
    { label: "Adult", count: count("adult"), each: cabinFare },
    { label: "Child", count: count("child"), each: cabinFare },
    { label: "Infant (10%)", count: count("infant"), each: infantFare },
  ].filter((line) => line.count > 0);
  const baggageFee = passengers.reduce((sum, p) => {
    const bags = wholeNumber(p.baggageBags) ?? 0;
    return sum + Math.max(0, bags - rules.freeBags) * rules.extraBagPrice;
  }, 0);
  const total = fares.reduce((sum, line) => sum + line.count * line.each, 0) + baggageFee;
  return { flightNumber, fares, baggageFee, total };
}

/** The request body for `POST /api/flight-bookings` passengers. */
export function toRequestPassengers(passengers: PassengerDraft[]) {
  return passengers.map((p) => ({
    fullName: p.fullName.trim(),
    dateOfBirth: p.dateOfBirth,
    passportOrIdNumber: p.passportOrIdNumber.trim(),
    baggageBags: wholeNumber(p.baggageBags) ?? 0,
    baggageWeightKg: wholeNumber(p.baggageWeightKg) ?? 0,
  }));
}
