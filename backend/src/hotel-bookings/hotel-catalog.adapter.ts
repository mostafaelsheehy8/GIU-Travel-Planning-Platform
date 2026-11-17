import { Injectable } from '@nestjs/common';
import { HotelsService } from '../hotels/hotels.service';
import { RoomsService } from '../hotels/rooms.service';
import { RoomDocument } from '../hotels/schemas/room.schema';
import {
  CatalogHotel,
  CatalogHotelProfile,
  CatalogPolicy,
  CatalogRoom,
  CatalogSearchHotel,
  HotelCatalog,
} from './hotel-catalog.port';

/**
 * HOTEL_CATALOG over Member 4's hotels module (HOTELS-DESIGN.md section 8):
 * HotelsService.findById / getPolicy and RoomsService.findRooms, converted to
 * the shapes this module uses.
 */
@Injectable()
export class HotelCatalogAdapter implements HotelCatalog {
  constructor(
    private readonly hotels: HotelsService,
    private readonly rooms: RoomsService,
  ) {}

  /** The hotel, including a deactivated one, or null. */
  async findById(hotelId: string): Promise<CatalogHotel | null> {
    const hotel = await this.hotels.findById(hotelId);
    if (!hotel) return null;
    return { id: hotel.id, name: hotel.name, isActive: hotel.isActive };
  }

  /** HTL-02: the profile, photos, amenities and policy, or null. */
  async getProfile(hotelId: string): Promise<CatalogHotelProfile | null> {
    const hotel = await this.hotels.findById(hotelId);
    if (!hotel) return null;
    return {
      id: hotel.id,
      name: hotel.name,
      isActive: hotel.isActive,
      address: hotel.address,
      cityId: hotel.cityId,
      countryCode: hotel.countryCode,
      description: hotel.description ?? null,
      starClass: hotel.starClass,
      amenities: [...hotel.amenities],
      // Each photo is a subdocument with its own _id (Member 4's photo routes
      // use it), which HotelPhoto does not declare.
      photos: hotel.photos.map((photo) => ({
        id: String((photo as typeof photo & { _id: unknown })._id),
        url: photo.url,
      })),
      policy: {
        checkInTime: hotel.policy?.checkInTime ?? null,
        checkOutTime: hotel.policy?.checkOutTime ?? null,
        cancellationTiers: (hotel.policy?.cancellationTiers ?? []).map(
          (tier) => ({
            daysBefore: tier.daysBefore,
            refundPercent: tier.refundPercent,
          }),
        ),
      },
    };
  }

  /** HTL-11: active hotels in one city or one country. */
  async findSearchableHotels(filter: {
    cityId?: string;
    countryCode?: string;
  }): Promise<CatalogSearchHotel[]> {
    const hotels = await this.hotels.findSearchableHotels(filter);
    return hotels.map((hotel) => ({
      id: hotel.id,
      name: hotel.name,
      starClass: hotel.starClass,
      cityId: hotel.cityId,
      countryCode: hotel.countryCode,
    }));
  }

  /** The hotel's active rooms (Member 4 leaves inactive rooms out). */
  async findRooms(hotelId: string): Promise<CatalogRoom[]> {
    return toCatalogRooms(await this.rooms.findRooms(hotelId));
  }

  /** HTL-11: the active rooms of many hotels, in one query. */
  async findRoomsForHotels(hotelIds: string[]): Promise<CatalogRoom[]> {
    return toCatalogRooms(await this.rooms.findRoomsForHotels(hotelIds));
  }

  /**
   * HTL-09, HTL-10. Member 4 returns null for an unknown hotel; that and a
   * policy the moderator has not set both mean no times and no tiers.
   */
  async getPolicy(hotelId: string): Promise<CatalogPolicy> {
    const policy = await this.hotels.getPolicy(hotelId);
    return {
      checkInTime: policy?.checkInTime ?? null,
      checkOutTime: policy?.checkOutTime ?? null,
      cancellationTiers: (policy?.cancellationTiers ?? []).map((tier) => ({
        daysBefore: tier.daysBefore,
        refundPercent: tier.refundPercent,
      })),
    };
  }
}

function toCatalogRooms(rooms: RoomDocument[]): CatalogRoom[] {
  return rooms.map((room) => ({
    id: room.id,
    hotelId: room.hotelId.toString(),
    name: room.name,
    type: room.type,
    beds: room.beds,
    maxOccupancy: room.maxOccupancy,
    pricePerNight: room.pricePerNight,
    availability: room.availability.map(({ startDate, endDate }) => ({
      startDate,
      endDate,
    })),
    blocks: room.blocks.map(({ startDate, endDate }) => ({
      startDate,
      endDate,
    })),
  }));
}
