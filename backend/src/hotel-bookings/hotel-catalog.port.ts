import { NotImplementedException } from '@nestjs/common';
import { NightRange } from './rules/coverage';

/**
 * What Member 5 reads from Member 4's hotels module (HOTELS-DESIGN.md section
 * 8). Member 5 depends on this interface instead of HotelsService, so this
 * module can be built and tested before the hotels module is on develop.
 * At integration, HOTEL_CATALOG is bound to an adapter over HotelsService.
 */
export const HOTEL_CATALOG = Symbol('HOTEL_CATALOG');

export interface CatalogHotel {
  id: string;
  name: string;
  isActive: boolean;
}

/** An active room (inactive rooms are never returned, agreed with Member 4). */
export interface CatalogRoom {
  id: string;
  hotelId: string;
  name: string;
  type: string;
  beds: number;
  maxOccupancy: number;
  /** USD cents. */
  pricePerNight: number;
  availability: NightRange[];
  blocks: NightRange[];
}

/** HTL-09, HTL-10. Null times and no tiers until the moderator sets them. */
export interface CatalogPolicy {
  checkInTime: string | null;
  checkOutTime: string | null;
  cancellationTiers: { daysBefore: number; refundPercent: number }[];
}

export interface HotelCatalog {
  /** The hotel, including deactivated ones, or null. */
  findById(hotelId: string): Promise<CatalogHotel | null>;
  /** The hotel's active rooms. */
  findRooms(hotelId: string): Promise<CatalogRoom[]>;
  getPolicy(hotelId: string): Promise<CatalogPolicy>;
}

const notIntegrated = () => {
  throw new NotImplementedException(
    'Hotel data is not integrated yet (Member 4)',
  );
};

/**
 * Used until Member 4's hotels module is on develop. Like the team's other
 * placeholders, it fails with 501 instead of guessing an answer.
 */
export const notIntegratedHotelCatalog: HotelCatalog = {
  findById: notIntegrated,
  findRooms: notIntegrated,
  getPolicy: notIntegrated,
};
