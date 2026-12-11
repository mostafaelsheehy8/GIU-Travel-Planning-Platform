/**
 * Self-check for typed itinerary amounts (ITN-10, ITN-14, ITN-16), and that
 * the shared formatMoney shows them as expected. The frontend has no test
 * runner, so this uses node:assert with no new package:
 *
 *   npx tsx lib/itineraries/money.check.ts
 *
 * Amounts are in the smallest unit, as the backend stores them.
 */
import assert from "node:assert/strict";
import { formatMoney } from "../format";
import { parseAmount, toAmountText } from "./money";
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
assert.equal(formatMoney(125000, "EGP").replace(/\s/g, " "), "EGP 1,250.00");
assert.equal(formatMoney(1500, "JPY"), "¥1,500");
assert.equal(formatMoney(25556, "USD"), "$255.56");
assert.equal(formatMoney(parseAmount("12.5", "EUR")!, "EUR"), "€12.50");
console.log("money helper: all 16 checks pass");
