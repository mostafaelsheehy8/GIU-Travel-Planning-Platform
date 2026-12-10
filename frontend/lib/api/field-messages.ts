/**
 * GEN-02: the API's field messages name its own fields and types ("beds must
 * be an integer number"). This turns them into sentences a user understands.
 * Wording only: the API still decides what is valid. A message this file does
 * not know keeps its text, with the field names written as words.
 */

/** Names that do not read well when they are only split into words. */
const LABELS: Record<string, string> = {
  arrivalLocal: "arrival time",
  baggageWeightKg: "baggage weight",
  checkIn: "check-in date",
  checkInTime: "check-in time",
  checkOut: "check-out date",
  checkOutTime: "check-out time",
  countryCode: "country",
  countryCodes: "countries",
  departureLocal: "departure time",
  maxBagWeightKg: "max weight per bag",
  maxOccupancy: "max guests",
  passportOrIdNumber: "passport or ID number",
};

/** Sent in the currency's smallest unit, so the API's limits would be read 100 times too high. */
const MONEY = /(price|pricePerNight|amount)$/i;

/** When one of these fails there is no usable value, so the field's other messages only repeat it. */
const MISSING = /(should not be empty|must not be blank|must be a string)$/;
const NOT_A_NUMBER = /must be (an integer number|a number conforming to the specified constraints)$/;
const MINIMUM = /must not be less than (-?[\d.]+)$/;

const REWRITES: [RegExp, string][] = [
  [MISSING, "is required"],
  [/must be an integer number$/, "must be a whole number"],
  [/must be a number conforming to the specified constraints$/, "must be a number"],
  [/must be a positive number$/, "must be more than 0"],
  [MINIMUM, "must be at least $1"],
  [/must not be greater than ([\d.]+)$/, "must be at most $1"],
  [/must be shorter than or equal to (\d+) characters$/, "must be at most $1 characters"],
  [/must be longer than or equal to (\d+) characters$/, "must be at least $1 characters"],
  [/must be an email$/, "must be a valid email address"],
  [/must be (a valid ISO 8601 date string|a Date instance|a date in YYYY-MM-DD format|a valid date \(YYYY-MM-DD\))$/, "must be a valid date"],
  [/must be a local date-time like .*$/, "must be a valid date and time"],
  [/must be a time in HH:mm format$/, "must be a valid time, like 14:30"],
  [/must be a 3-letter IATA airport code$/, "must be a 3-letter airport code, like CAI"],
  [/must (be (a mongodb id|a valid id|one of the following values: .*)|be an? \w+ from the reference data.*|be \w+ from the reference data.*)$/, "must be chosen from the list"],
  [/must match .* regular expression$/, "is not valid"],
  [/; (unknown|unsupported): .*$/, ""],
  [/^.* must contain at least (\d+) elements$/, "Choose at least $1"],
  [/^.* must contain no more than (\d+) elements$/, "Use at most $1"],
  [/^(All .* elements must be unique|Each daysBefore\w* threshold .*)$/, "Each one can be used only once"],
];

function label(name: string): string {
  return (
    LABELS[name] ??
    name
      .replace(/Id$/, "")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
  );
}

function sentence(text: string): string {
  const start = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(start) ? start : `${start}.`;
}

function rewrite(name: string, field: string, message: string): string {
  let text = message;
  for (const [pattern, words] of REWRITES) text = text.replace(pattern, words);
  for (const subject of [field, name]) {
    if (text.startsWith(`${subject} `)) {
      text = label(name) + text.slice(subject.length);
      break;
    }
  }
  // Other fields in the same message, as in "checkOut must be after checkIn".
  return sentence(text.replace(/\b[a-z]+(?:[A-Z][a-z]+)+\b/g, label));
}

/** One field's messages from the API, as sentences to show to the user. */
export function friendlyMessages(field: string, messages: string[]): string[] {
  const name = field.split(".").at(-1) ?? field;
  const missing = messages.find((m) => MISSING.test(m));
  if (missing) return [rewrite(name, field, missing)];

  const minimum = messages.map((m) => MINIMUM.exec(m)?.[1]).find((m) => m !== undefined);
  const notANumber = messages.find((m) => NOT_A_NUMBER.test(m));

  if (MONEY.test(name)) {
    if (minimum !== undefined) {
      return [sentence(`${label(name)} must be ${Number(minimum) > 0 ? "more than 0" : "0 or more"}`)];
    }
    if (notANumber) return [sentence(`${label(name)} must be a valid amount`)];
    if (messages.some((m) => /must not be greater than \d/.test(m))) return [sentence(`${label(name)} is too high`)];
  }
  if (notANumber) {
    const text = rewrite(name, field, notANumber);
    return [minimum === undefined ? text : text.replace(/\.$/, ` of at least ${minimum}.`)];
  }
  return [...new Set(messages.map((m) => rewrite(name, field, m)))];
}
