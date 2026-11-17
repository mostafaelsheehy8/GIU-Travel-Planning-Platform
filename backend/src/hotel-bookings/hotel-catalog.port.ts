import { NightRange } from './rules/coverage';

/**
 * What Member 5 reads from Member 4's hotels module (HOTELS-DESIGN.md section
 * 8). The services depend on this interface, bound to HotelCatalogAdapter
 * (over HotelsService and RoomsService), so their tests can use a fake.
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

/** HTL-02: the hotel profile shown on its details page (Member 4's HTL-01). */
export interface CatalogHotelProfile extends CatalogHotel {
  address: string;
  cityId: string;
  countryCode: string;
  description: string | null;
  starClass: number;
  amenities: string[];
  photos: { id: string; url: string }[];
  policy: CatalogPolicy;
}

/** HTL-11: an active hotel as search needs it. */
export interface CatalogSearchHotel {
  id: string;
  name: string;
  starClass: number;
  cityId: string;
  countryCode: string;
}

export interface HotelCatalog {
  /** HTL-11: active hotels in one city or one country. */
  findSearchableHotels(filter: {
    cityId?: string;
    countryCode?: string;
  }): Promise<CatalogSearchHotel[]>;
  /** HTL-11: the active rooms of many hotels, in one query. */
  findRoomsForHotels(hotelIds: string[]): Promise<CatalogRoom[]>;
  /** The hotel, including deactivated ones, or null. */
  findById(hotelId: string): Promise<CatalogHotel | null>;
  /** The full profile, including a deactivated hotel's, or null. */
  getProfile(hotelId: string): Promise<CatalogHotelProfile | null>;
  /** The hotel's active rooms. */
  findRooms(hotelId: string): Promise<CatalogRoom[]>;
  getPolicy(hotelId: string): Promise<CatalogPolicy>;
}
