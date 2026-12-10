/**
 * Self-check for the wording of field errors (GEN-02). The frontend has no
 * test runner, so this uses node:assert with no new package:
 *
 *   npx tsx lib/api/field-messages.check.ts
 */
import assert from "node:assert/strict";
import { ApiError } from "./errors";
import { friendlyMessages } from "./field-messages";

const cases: [field: string, api: string[], shown: string[]][] = [
  ["name", ["name should not be empty"], ["Name is required."]],
  ["name", ["name should not be empty", "name must be a string"], ["Name is required."]],
  ["email", ["email must be an email"], ["Email must be a valid email address."]],
  [
    "password",
    ["password must have at least 8 characters", "password must include at least one digit"],
    ["Password must have at least 8 characters.", "Password must include at least one digit."],
  ],
  ["beds", ["beds must not be less than 1", "beds must be an integer number"], ["Beds must be a whole number of at least 1."]],
  ["beds", ["beds must not be less than 1"], ["Beds must be at least 1."]],
  ["tiers.0.refundPercent", ["refundPercent must not be greater than 100"], ["Refund percent must be at most 100."]],
  // Money is in cents: the API's own number must never be shown.
  ["pricePerNight", ["pricePerNight must not be less than 1", "pricePerNight must be an integer number"], ["Price per night must be more than 0."]],
  ["minPrice", ["minPrice must not be less than 0"], ["Min price must be 0 or more."]],
  ["cost.amount", ["amount must not be greater than 100000000 (in the currency's smallest unit)"], ["Amount is too high."]],
  ["departureAirport", ["departureAirport must be a 3-letter IATA airport code"], ["Departure airport must be a 3-letter airport code, like CAI."]],
  [
    "departureLocal",
    ["departureLocal must be a local date-time like 2026-12-01T08:30, with no Z or offset"],
    ["Departure time must be a valid date and time."],
  ],
  ["checkIn", ["checkIn cannot be in the past"], ["Check-in date cannot be in the past."]],
  ["checkOut", ["checkOut must be after checkIn"], ["Check-out date must be after check-in date."]],
  ["cityId", ["cityId must be a city from the reference data; unknown: atlantis"], ["City must be chosen from the list."]],
  ["countryCodes", ["countryCodes must contain at least 1 elements"], ["Choose at least 1."]],
  ["cost.currency", ["cost.currency must be a supported currency; unsupported: XXX"], ["Currency must be a supported currency."]],
  ["targetType", ["targetType must be one of the following values: post, comment"], ["Target type must be chosen from the list."]],
  ["tiers", ["Each daysBeforeDeparture threshold can be used only once"], ["Each one can be used only once."]],
  // Already a sentence: only the full stop is added.
  ["rooms", ["Select at least one room"], ["Select at least one room."]],
  ["passengers.0.fullName", ["Passenger full name is required"], ["Passenger full name is required."]],
];
for (const [field, api, shown] of cases) assert.deepEqual(friendlyMessages(field, api), shown, field);

// Every form reads the messages from ApiError, and the field keys stay the API's.
const error = new ApiError(400, { message: "Validation failed", details: [{ field: "tiers.0.refundPercent", messages: ["refundPercent must not be less than 0"] }] });
assert.deepEqual(error.fieldErrors, { "tiers.0.refundPercent": ["Refund percent must be at least 0."] });
assert.deepEqual(new ApiError(500, null).details, []);

console.log(`field-messages: ${cases.length + 2} checks passed`);
