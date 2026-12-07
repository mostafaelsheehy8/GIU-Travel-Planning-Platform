/**
 * Self-check for the itinerary money helper (ITN-10, ITN-14, ITN-16). The
 * frontend has no test runner, so this uses node:assert with no new package:
 *
 *   npx tsx lib/itineraries/money.check.ts
 *
 * Amounts are in the smallest unit, as the backend stores them.
 */
import assert from "node:assert/strict";
import { parseAmount, toAmountText, formatItineraryMoney } from "./money";
assert.equal(parseAmount("12.5", "EGP"), 1250);
assert.equal(parseAmount("12.05", "EGP"), 1205);
assert.equal(parseAmount("1,250.00", "USD"), 125000);
assert.equal(parseAmount("0", "USD"), 0);
assert.equal(parseAmount("12.345", "USD"), null);
assert.equal(parseAmount("-1", "USD"), null);
assert.equal(parseAmount("abc", "USD"), null);
assert.equal(parseAmount("1500", "JPY"), 1500);
assert.equal(parseAmount("1500.5", "JPY"), null);
assert.equal(parseAmount("0.29", "USD"), 29);
assert.equal(toAmountText(1250, "EGP"), "12.50");
assert.equal(toAmountText(1500, "JPY"), "1500");
assert.equal(formatItineraryMoney(125000, "EGP"), "EGP 1,250.00");
assert.equal(formatItineraryMoney(1500, "JPY"), "JPY 1,500");
console.log("money helper: all 14 checks pass");
