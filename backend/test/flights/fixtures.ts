import { Types } from 'mongoose';
import { CabinClass } from '../../src/flights/flight.enums';

/** Test data for the flights specs. Lives outside src so it is not built. */

const HOUR = 60 * 60 * 1000;

export function cabinData(overrides: Record<string, unknown> = {}) {
  return {
    class: CabinClass.ECONOMY,
    totalSeats: 100,
    price: 15000,
    freeBagsPerPassenger: 1,
    maxBagWeightKg: 23,
    ...overrides,
  };
}

/** A valid Scheduled flight from CAI to DXB departing in 2 days. */
export function flightData(
  airlineId: Types.ObjectId,
  overrides: Record<string, unknown> = {},
) {
  const departure = new Date(Date.now() + 48 * HOUR);
  return {
    airlineId,
    flightNumber: 'MS101',
    departureAirport: 'CAI',
    arrivalAirport: 'DXB',
    departureTimeUtc: departure,
    arrivalTimeUtc: new Date(departure.getTime() + 3.5 * HOUR),
    departureTimeZone: 'Africa/Cairo',
    arrivalTimeZone: 'Asia/Dubai',
    departureLocalDate: '2026-12-01',
    durationMinutes: 210,
    cabins: [cabinData()],
    ...overrides,
  };
}
