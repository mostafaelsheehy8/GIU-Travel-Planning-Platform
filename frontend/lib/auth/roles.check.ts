/**
 * Self-check for the open-redirect guard (ACC-10). The frontend has no test
 * runner, so this uses node:assert with no new package:
 *
 *   npx tsx lib/auth/roles.check.ts
 */
import assert from "node:assert/strict";
import { safeNext } from "./roles";

const refused = [
  null,
  "",
  "https://evil.com",
  "//evil.com",
  "/\\evil.com",
  "/\\[",
  "/\t/evil.com",
  "/\n/evil.com",
  "/.//evil.com",
  "/a/..//evil.com",
  "/login?next=/",
  "/auth/refresh?next=/",
];
for (const next of refused) assert.equal(safeNext(next), null, JSON.stringify(next));

const kept = [
  "/",
  "/account/bookings?page=2",
  "/hotels/1/reserve?checkIn=2026-12-20&rooms=a&rooms=b",
  "/pay/hotel/1?returnTo=%2Faccount%2Freservations%2F1",
];
for (const next of kept) assert.equal(safeNext(next), next);

console.log(`safeNext: all ${refused.length + kept.length} checks pass`);
