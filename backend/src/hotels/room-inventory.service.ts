import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, UpdateQuery } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { Page } from '../common/pagination';
import { todayInPlatformZone } from '../common/time';
import { byStartDate, findOverlap, NightRange, subtract } from './date-ranges';
import {
  LockConflict,
  LockOwner,
  RESERVATION_INVENTORY,
  ReservationInventory,
  ReservationOverlap,
} from './hotels.ports';
import { NightStatusView, roomNightStatuses } from './room-status';
import { RoomsService } from './rooms.service';

export interface RoomStatusView {
  roomId: string;
  name: string;
  type: string;
  isActive: boolean;
  nights: NightStatusView[];
}
import { Room, RoomDocument } from './schemas/room.schema';

/** A change re-reads the room this many times if another change lands first. */
const MAX_ATTEMPTS = 3;

type StoredRange = NightRange & { _id: Types.ObjectId };
type RoomSnapshot = {
  _id: Types.ObjectId;
  rangesVersion: number;
  availability: StoredRange[];
};

/**
 * HTL-04, HTL-05, HTL-06: a room's bookable ranges, blocks, deactivation and
 * deletion. Conflicts with reservations go through Member 5's room-night locks
 * (HOTELS-DESIGN.md section 4). None of these steps runs inside a transaction.
 */
@Injectable()
export class RoomInventoryService {
  constructor(
    @InjectModel(Room.name) private readonly rooms: Model<Room>,
    private readonly roomsService: RoomsService,
    @Inject(RESERVATION_INVENTORY)
    private readonly inventory: ReservationInventory,
  ) {}

  /**
   * HTL-04: a new bookable range must not overlap another range of the room
   * (409). Adjacent ranges are fine. This never affects reservations, so it
   * needs no lock.
   */
  async addRange(
    user: AuthenticatedUser,
    hotelId: string,
    roomId: string,
    range: NightRange,
  ): Promise<RoomDocument> {
    await this.roomsService.findOwnedOrThrow(user, hotelId, roomId);

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const room = await this.snapshot(roomId);
      const clash = findOverlap(room.availability, range);
      if (clash) {
        throw new ConflictException(
          `The range overlaps the bookable range ${clash.startDate} to ${clash.endDate}`,
        );
      }
      const updated = await this.saveIfUnchanged(room, {
        $push: {
          availability: {
            $each: [{ startDate: range.startDate, endDate: range.endDate }],
            $sort: { startDate: 1 },
          },
        },
      });
      if (updated) return updated;
    }
    throw this.busy();
  }

  /**
   * HTL-05: those nights stop being bookable; a range is split if the middle
   * is removed. Each removed night is locked first, so this is refused (409)
   * when a Confirmed reservation or an unexpired hold has it (team decision:
   * holds too, matching HTL-06). Nights that were not bookable are ignored.
   */
  async removeRange(
    user: AuthenticatedUser,
    hotelId: string,
    roomId: string,
    cut: NightRange,
  ): Promise<RoomDocument> {
    const owned = await this.roomsService.findOwnedOrThrow(
      user,
      hotelId,
      roomId,
    );

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const room = await this.snapshot(roomId);
      const { untouched, remainders, removed } = subtract(
        room.availability,
        cut,
      );
      if (removed.length === 0) return owned;

      const owner: LockOwner = {
        kind: 'MAINTENANCE',
        opId: new Types.ObjectId().toString(),
      };
      try {
        for (const nights of removed) {
          const result = await this.inventory.lockNights(
            roomId,
            nights.startDate,
            nights.endDate,
            owner,
          );
          if (!result.ok) throw conflictFrom(result.conflict);
        }
        const next = [...untouched, ...remainders].sort(byStartDate);
        const updated = await this.saveIfUnchanged(room, {
          $set: { availability: next },
        });
        if (updated) return updated;
      } finally {
        // The maintenance locks only guard the change itself.
        await this.inventory.unlockNights(owner);
      }
    }
    throw this.busy();
  }

  /**
   * HTL-06: blocked nights cannot be booked. The block takes room-night locks
   * first, so it is refused (409) when a Confirmed reservation, an unexpired
   * hold or another block has any of those nights.
   */
  async block(
    user: AuthenticatedUser,
    hotelId: string,
    roomId: string,
    range: NightRange,
  ): Promise<RoomDocument> {
    await this.roomsService.findOwnedOrThrow(user, hotelId, roomId);

    const blockId = new Types.ObjectId();
    const owner: LockOwner = { kind: 'BLOCK', blockId: blockId.toString() };
    const locked = await this.inventory.lockNights(
      roomId,
      range.startDate,
      range.endDate,
      owner,
    );
    if (!locked.ok) throw conflictFrom(locked.conflict);

    try {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const room = await this.snapshot(roomId);
        const updated = await this.saveIfUnchanged(room, {
          $push: {
            blocks: {
              $each: [
                {
                  _id: blockId,
                  startDate: range.startDate,
                  endDate: range.endDate,
                },
              ],
              $sort: { startDate: 1 },
            },
          },
        });
        if (updated) return updated;
      }
      throw this.busy();
    } catch (error) {
      // The block was not saved, so its locks must not stay behind.
      await this.inventory.unlockNights(owner);
      throw error;
    }
  }

  /**
   * Removes a block (team decision), so its nights can be booked again. The
   * block is removed from the room first, then its locks are released, so a
   * new hold can never take a night that still shows as blocked.
   */
  async unblock(
    user: AuthenticatedUser,
    hotelId: string,
    roomId: string,
    blockId: string,
  ): Promise<RoomDocument> {
    await this.roomsService.findOwnedOrThrow(user, hotelId, roomId);

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const room = await this.rooms
        .findById(roomId, { rangesVersion: 1, blocks: 1, availability: 1 })
        .lean<RoomSnapshot & { blocks: StoredRange[] }>();
      if (!room) throw new NotFoundException('Room not found');
      if (!room.blocks.some((block) => block._id.toString() === blockId)) {
        throw new NotFoundException('Block not found in this room');
      }
      const updated = await this.saveIfUnchanged(room, {
        $pull: { blocks: { _id: new Types.ObjectId(blockId) } },
      });
      if (updated) {
        await this.inventory.unlockNights({ kind: 'BLOCK', blockId });
        return updated;
      }
    }
    throw this.busy();
  }

  /**
   * Reactivates a room (team decision). Making a room bookable again cannot
   * clash with a reservation, so no check is needed.
   */
  async reactivate(
    user: AuthenticatedUser,
    hotelId: string,
    roomId: string,
  ): Promise<RoomDocument> {
    const room = await this.roomsService.findOwnedOrThrow(
      user,
      hotelId,
      roomId,
    );
    const updated = await this.rooms.findOneAndUpdate(
      { _id: room._id },
      { $set: { isActive: true } },
      { new: true },
    );
    if (!updated) throw new NotFoundException('Room not found');
    return updated;
  }

  /**
   * HTL-06: a deactivated room is excluded from search. It is saved as
   * inactive first, then checked, so a hold made at the same moment either
   * sees the inactive room (Member 5 checks after committing) or is found
   * here. Refused (409) if a Confirmed reservation or an unexpired hold has
   * any night from today on; the room is then set back to active.
   */
  async deactivate(
    user: AuthenticatedUser,
    hotelId: string,
    roomId: string,
  ): Promise<RoomDocument> {
    const room = await this.roomsService.findOwnedOrThrow(
      user,
      hotelId,
      roomId,
    );
    const deactivated = await this.rooms.findOneAndUpdate(
      { _id: room._id, isActive: true },
      { $set: { isActive: false } },
      { new: true },
    );
    // Already inactive: nothing to do.
    if (!deactivated)
      return this.roomsService.findOwnedOrThrow(user, hotelId, roomId);

    try {
      const reservations = await this.inventory.findOverlapping(
        [roomId],
        todayInPlatformZone(),
      );
      if (reservations.length > 0) {
        throw new ConflictException(
          `The room cannot be deactivated: ${describe(reservations)}`,
        );
      }
      return deactivated;
    } catch (error) {
      await this.rooms.updateOne(
        { _id: room._id },
        { $set: { isActive: true } },
      );
      throw error;
    }
  }

  /**
   * HTL-06: only a room that has never been in any reservation (any status)
   * can be deleted. Saved as inactive first, then checked, for the same
   * reason as deactivate; restored if it cannot be deleted. Its block locks
   * are released after the delete.
   */
  async remove(
    user: AuthenticatedUser,
    hotelId: string,
    roomId: string,
  ): Promise<void> {
    const room = await this.roomsService.findOwnedOrThrow(
      user,
      hotelId,
      roomId,
    );
    const wasActive = room.isActive;
    await this.rooms.updateOne(
      { _id: room._id },
      { $set: { isActive: false } },
    );

    try {
      if (await this.inventory.hasEverBeenReserved(roomId)) {
        throw new ConflictException(
          'The room has been reserved before, so it cannot be deleted. Deactivate it instead.',
        );
      }
    } catch (error) {
      if (wasActive) {
        await this.rooms.updateOne(
          { _id: room._id },
          { $set: { isActive: true } },
        );
      }
      throw error;
    }

    const deleted = await this.rooms.findOneAndDelete({ _id: room._id });
    if (!deleted) throw new NotFoundException('Room not found');
    for (const block of deleted.blocks) {
      const { id } = block as unknown as { id: string };
      await this.inventory.unlockNights({ kind: 'BLOCK', blockId: id });
    }
  }

  /**
   * HTL-08: each room's status for every night in [from, to), 10 rooms per
   * page (sorted by name, inactive rooms included). One reservation lookup
   * covers the whole page.
   */
  async statusGrid(
    user: AuthenticatedUser,
    hotelId: string,
    from: string,
    to: string,
    page: number,
  ): Promise<Page<RoomStatusView> & { from: string; to: string }> {
    const rooms = await this.roomsService.list(user, hotelId, page);
    const roomIds = rooms.data.map((room) => room.id as string);
    const reservations =
      roomIds.length > 0
        ? await this.inventory.findOverlapping(roomIds, from, to)
        : [];

    const data = rooms.data.map((room) => ({
      roomId: room.id as string,
      name: room.name,
      type: room.type,
      isActive: room.isActive,
      nights: roomNightStatuses(
        {
          availability: room.availability,
          blocks: room.blocks.map((block) => ({
            id: (block as unknown as { id: string }).id,
            startDate: block.startDate,
            endDate: block.endDate,
          })),
        },
        reservations.filter((r) => r.roomId === room.id),
        from,
        to,
      ),
    }));
    return { from, to, ...rooms, data };
  }

  private async snapshot(roomId: string): Promise<RoomSnapshot> {
    const room = await this.rooms
      .findById(roomId, { rangesVersion: 1, availability: 1 })
      .lean<RoomSnapshot>();
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }

  /**
   * Saves only if no other change to the room's ranges happened since
   * `room` was read. Null means try again; 404 if the room was deleted.
   */
  private async saveIfUnchanged(
    room: RoomSnapshot,
    update: UpdateQuery<Room>,
  ): Promise<RoomDocument | null> {
    const updated = await this.rooms.findOneAndUpdate(
      { _id: room._id, rangesVersion: room.rangesVersion },
      { ...update, $inc: { rangesVersion: 1 } },
      { new: true, runValidators: true },
    );
    if (updated) return updated;
    if (!(await this.rooms.exists({ _id: room._id }))) {
      throw new NotFoundException('Room not found');
    }
    return null;
  }

  private busy(): ConflictException {
    return new ConflictException(
      'The room was changed by another request at the same time. Please try again.',
    );
  }
}

/** A 409 that names who holds the night. */
function conflictFrom(conflict: LockConflict): ConflictException {
  const { night, owner } = conflict;
  switch (owner.kind) {
    case 'RESERVATION':
      return new ConflictException(
        conflict.reference
          ? `The night of ${night} is booked by reservation ${conflict.reference} (${conflict.status})`
          : `The night of ${night} is held by a reservation waiting for payment`,
      );
    case 'BLOCK':
      return new ConflictException(`The night of ${night} is already blocked`);
    case 'MAINTENANCE':
      return new ConflictException(
        `The night of ${night} is being changed by another request. Please try again.`,
      );
  }
}

function describe(reservations: ReservationOverlap[]): string {
  return reservations
    .map((r) =>
      r.reference
        ? `reservation ${r.reference} (${r.status}, ${r.checkIn} to ${r.checkOut})`
        : `a reservation waiting for payment (${r.checkIn} to ${r.checkOut})`,
    )
    .join('; ');
}
