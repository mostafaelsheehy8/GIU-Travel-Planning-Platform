import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, isValidObjectId, Model, Types } from 'mongoose';
import {
  LockConflict,
  LockOwner,
  LockResult,
  ReservationInventory,
  ReservationOverlap,
} from '../hotels/hotels.ports';
import { isDuplicateKeyError, RoomLocksService } from './room-locks.service';
import { isValidDate, listNights } from './rules/dates';
import { HotelReservation } from './schemas/hotel-reservation.schema';
import { LockOwnerKind, RoomNightLock } from './schemas/room-night-lock.schema';

/** Tries before giving up when locks keep changing under a request. */
const MAX_ATTEMPTS = 3;

/** Member 4's owner shape to the lock document's { ownerKind, ownerId }. */
function toLockKey(owner: LockOwner): { kind: LockOwnerKind; id: string } {
  switch (owner.kind) {
    case 'RESERVATION':
      return { kind: owner.kind, id: owner.reservationId };
    case 'BLOCK':
      return { kind: owner.kind, id: owner.blockId };
    case 'MAINTENANCE':
      return { kind: owner.kind, id: owner.opId };
  }
}

function toLockOwner(lock: RoomNightLock): LockOwner {
  switch (lock.ownerKind) {
    case 'RESERVATION':
      return { kind: 'RESERVATION', reservationId: lock.ownerId };
    case 'BLOCK':
      return { kind: 'BLOCK', blockId: lock.ownerId };
    case 'MAINTENANCE':
      return { kind: 'MAINTENANCE', opId: lock.ownerId };
  }
}

/**
 * RESERVATION_INVENTORY for Member 4 (hotels/hotels.ports.ts, HOTELS-DESIGN.md
 * section 4): blocks (HTL-06) and removals of bookable nights (HTL-05) take
 * the same room-night locks as holds, so only one of them can win a night.
 */
@Injectable()
export class ReservationInventoryService implements ReservationInventory {
  constructor(
    @InjectModel(HotelReservation.name)
    private readonly reservations: Model<HotelReservation>,
    @InjectConnection() private readonly connection: Connection,
    private readonly locks: RoomLocksService,
  ) {}

  /**
   * Locks every night in [from, to) of one room for `owner`, or none. Locks of
   * an expired hold count as free and are released; the hold's status is left
   * to Member 6's worker. Block and maintenance locks never expire.
   */
  async lockNights(
    roomId: string,
    from: string,
    to: string,
    owner: LockOwner,
    now: Date = new Date(),
  ): Promise<LockResult> {
    const nights = this.nightsOf(from, to);
    const roomIds = [this.objectId(roomId)];
    const key = toLockKey(owner);
    await this.locks.releaseExpired(roomIds, nights, now);

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        await this.insertAll(roomIds, nights, key);
        return { ok: true };
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        // An expired hold's locks were in the way: they are free, try again.
        if ((await this.locks.releaseExpired(roomIds, nights, now)) > 0) {
          continue;
        }
        const conflict = await this.conflict(roomIds, nights);
        if (conflict) return { ok: false, conflict };
        // The clashing lock was released in the meantime: try again.
      }
    }
    throw new ConflictException(
      'These nights are changing at the moment; please try again',
    );
  }

  /** Releases every lock held by `owner`. Safe to call more than once. */
  async unlockNights(owner: LockOwner): Promise<void> {
    const { kind, id } = toLockKey(owner);
    await this.locks.releaseOwner(kind, id);
  }

  /**
   * HTL-05, HTL-06, HTL-08: Confirmed and Completed reservations and
   * unexpired Pending Payment holds sharing a night with [from, to), one row
   * per room per reservation. Without `to` there is no end date. Blocks are
   * never returned.
   *
   * Completed (Member 5, for the HTL-08 grid): a past stay stays Booked after
   * the 00:05 job completes it. A stay is only Completed once its check-out is
   * before today, so a check from today on (deactivating a room) never sees it.
   */
  async findOverlapping(
    roomIds: string[],
    from: string,
    to?: string,
    now: Date = new Date(),
  ): Promise<ReservationOverlap[]> {
    const ids = roomIds.filter((id) => isValidObjectId(id));
    if (ids.length === 0) return [];

    const found = await this.reservations
      .find({
        'rooms.roomId': { $in: ids.map((id) => new Types.ObjectId(id)) },
        $or: [
          { status: { $in: ['Confirmed', 'Completed'] } },
          { status: 'Pending Payment', holdExpiresAt: { $gt: now } },
        ],
        // Nights [checkIn, checkOut) and [from, to) share at least one night.
        checkOut: { $gt: from },
        ...(to !== undefined && { checkIn: { $lt: to } }),
      })
      .sort({ checkIn: 1, _id: 1 })
      .lean();

    const wanted = new Set(ids);
    return found.flatMap((reservation) =>
      reservation.rooms
        .filter((room) => wanted.has(room.roomId.toString()))
        .map((room) => ({
          roomId: room.roomId.toString(),
          reservationId: reservation._id.toString(),
          reference: reservation.reference,
          status: reservation.status,
          checkIn: reservation.checkIn,
          checkOut: reservation.checkOut,
        })),
    );
  }

  /** HTL-06: true if the room was ever in a reservation, of any status. */
  async hasEverBeenReserved(roomId: string): Promise<boolean> {
    if (!isValidObjectId(roomId)) return false;
    const found = await this.reservations.exists({
      'rooms.roomId': new Types.ObjectId(roomId),
    });
    return found !== null;
  }

  private nightsOf(from: string, to: string): string[] {
    if (!isValidDate(from) || !isValidDate(to) || to <= from) {
      throw new BadRequestException(
        'from and to must be dates (YYYY-MM-DD) with to after from',
      );
    }
    return listNights(from, to);
  }

  private objectId(id: string): Types.ObjectId {
    if (!isValidObjectId(id)) throw new BadRequestException('Invalid room id');
    return new Types.ObjectId(id);
  }

  /** Every lock or none, in one transaction. */
  private async insertAll(
    roomIds: Types.ObjectId[],
    nights: string[],
    key: { kind: LockOwnerKind; id: string },
  ): Promise<void> {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(() =>
        this.locks.insert(roomIds, nights, key, null, session),
      );
    } finally {
      await session.endSession();
    }
  }

  /**
   * Who holds the first taken night, with the reservation's reference and
   * status. Null if no lock is there any more.
   */
  private async conflict(
    roomIds: Types.ObjectId[],
    nights: string[],
  ): Promise<LockConflict | null> {
    const lock = await this.locks.findFirst(roomIds, nights);
    if (!lock) return null;
    const owner = toLockOwner(lock);
    if (lock.ownerKind !== 'RESERVATION') return { night: lock.night, owner };

    const reservation = isValidObjectId(lock.ownerId)
      ? await this.reservations
          .findById(lock.ownerId, { reference: 1, status: 1 })
          .lean()
      : null;
    return {
      night: lock.night,
      owner,
      reference: reservation?.reference ?? null,
      status: reservation?.status,
    };
  }
}
