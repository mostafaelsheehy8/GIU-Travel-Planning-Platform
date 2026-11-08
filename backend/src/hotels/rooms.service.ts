import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { CreateRoomDto, UpdateRoomDto } from './dto/room.dto';
import { HotelsService } from './hotels.service';
import { Room, ROOM_NAME_COLLATION, RoomDocument } from './schemas/room.schema';

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: number })?.code === 11000;
}

@Injectable()
export class RoomsService {
  constructor(
    @InjectModel(Room.name) private readonly rooms: Model<Room>,
    private readonly hotels: HotelsService,
  ) {}

  /** HTL-03: the room name must be unique within the hotel, ignoring case (409). */
  async create(
    user: AuthenticatedUser,
    hotelId: string,
    dto: CreateRoomDto,
  ): Promise<RoomDocument> {
    const hotel = await this.hotels.findOwnedOrThrow(user, hotelId);
    try {
      return await this.rooms.create({ ...dto, hotelId: hotel._id });
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new ConflictException(
          `This hotel already has a room named "${dto.name}"`,
        );
      }
      throw error;
    }
  }

  /** The moderator's room list, including inactive rooms, sorted by name. */
  async list(
    user: AuthenticatedUser,
    hotelId: string,
    page: number,
  ): Promise<Page<RoomDocument>> {
    const hotel = await this.hotels.findOwnedOrThrow(user, hotelId);
    const filter = { hotelId: hotel._id };
    const [rows, total] = await Promise.all([
      this.rooms
        .find(filter)
        .collation(ROOM_NAME_COLLATION)
        .sort({ name: 1, _id: 1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE),
      this.rooms.countDocuments(filter),
    ]);
    return toPage(rows, total, page);
  }

  /**
   * HTL-05: beds, occupancy and price. New reservations use the new values.
   * Deactivation (isActive) goes through RoomInventoryService instead.
   */
  async update(
    user: AuthenticatedUser,
    hotelId: string,
    roomId: string,
    fields: Pick<UpdateRoomDto, 'beds' | 'maxOccupancy' | 'pricePerNight'>,
  ): Promise<RoomDocument> {
    const room = await this.findOwnedOrThrow(user, hotelId, roomId);
    if (Object.keys(fields).length === 0) return room;
    const updated = await this.rooms.findOneAndUpdate(
      { _id: room._id, hotelId: room.hotelId },
      { $set: { ...fields } },
      { new: true, runValidators: true },
    );
    if (!updated) throw new NotFoundException('Room not found');
    return updated;
  }

  /**
   * For Member 5 (HTL-11, HTL-15, HTL-16): a hotel's active rooms, with their
   * bookable ranges and blocks. Empty for a malformed id.
   */
  async findRooms(hotelId: string): Promise<RoomDocument[]> {
    return this.findRoomsForHotels([hotelId]);
  }

  /** The same for many hotels in one query, so search needs no query per hotel. */
  async findRoomsForHotels(hotelIds: string[]): Promise<RoomDocument[]> {
    const ids = hotelIds.filter((id) => isValidObjectId(id));
    if (ids.length === 0) return [];
    return this.rooms
      .find({ hotelId: { $in: ids }, isActive: true })
      .collation(ROOM_NAME_COLLATION)
      .sort({ hotelId: 1, name: 1 });
  }

  /**
   * A room of a hotel the caller moderates. 404 if the hotel does not exist or
   * the room is not in it; 403 if it is not the moderator's hotel.
   */
  async findOwnedOrThrow(
    user: AuthenticatedUser,
    hotelId: string,
    roomId: string,
  ): Promise<RoomDocument> {
    const hotel = await this.hotels.findOwnedOrThrow(user, hotelId);
    const room = isValidObjectId(roomId)
      ? await this.rooms.findOne({ _id: roomId, hotelId: hotel._id })
      : null;
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }
}
