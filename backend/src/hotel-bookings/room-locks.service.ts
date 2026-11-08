import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { LockOwnerKind, RoomNightLock } from './schemas/room-night-lock.schema';

/**
 * The room-night locks (HTL-18, agreed with Member 4 in HOTELS-DESIGN.md
 * section 4). The unique index on { roomId, night } lets only one owner take a
 * night, whoever writes first.
 */
@Injectable()
export class RoomLocksService {
  constructor(
    @InjectModel(RoomNightLock.name)
    private readonly locks: Model<RoomNightLock>,
  ) {}

  /**
   * Deletes the locks of holds that have expired on these rooms and nights, so
   * the nights count as free. The reservation's status is not changed here:
   * Member 6's worker moves it to Expired and cancels its PaymentIntent.
   */
  async releaseExpired(
    roomIds: Types.ObjectId[],
    nights: string[],
    now: Date,
  ): Promise<number> {
    const result = await this.locks.deleteMany({
      roomId: { $in: roomIds },
      night: { $in: nights },
      ownerKind: 'RESERVATION',
      expiresAt: { $ne: null, $lte: now },
    });
    return result.deletedCount;
  }

  /** Takes every lock or none; a taken night fails with error code 11000. */
  async insert(
    roomIds: Types.ObjectId[],
    nights: string[],
    owner: { kind: LockOwnerKind; id: string },
    expiresAt: Date | null,
    session: ClientSession,
  ): Promise<void> {
    const docs = roomIds.flatMap((roomId) =>
      nights.map((night) => ({
        roomId,
        night,
        ownerKind: owner.kind,
        ownerId: owner.id,
        expiresAt,
      })),
    );
    await this.locks.insertMany(docs, { session, ordered: true });
  }

  /** The earliest lock on these rooms and nights, to report who holds it. */
  findFirst(
    roomIds: Types.ObjectId[],
    nights: string[],
  ): Promise<RoomNightLock | null> {
    return this.locks
      .findOne({ roomId: { $in: roomIds }, night: { $in: nights } })
      .sort({ night: 1 })
      .lean<RoomNightLock>()
      .exec();
  }

  /**
   * HTL-17: a paid hold's locks never expire. Returns how many locks the
   * owner had, so the caller can check none were released in the meantime.
   */
  async makePermanent(
    ownerId: string,
    session: ClientSession,
  ): Promise<number> {
    const result = await this.locks.updateMany(
      { ownerKind: 'RESERVATION', ownerId },
      { $set: { expiresAt: null } },
      { session },
    );
    return result.matchedCount;
  }

  async releaseOwner(
    kind: LockOwnerKind,
    ownerId: string,
    session?: ClientSession,
  ): Promise<void> {
    await this.locks.deleteMany({ ownerKind: kind, ownerId }, { session });
  }
}

/** MongoDB's duplicate-key error, including inside a bulk insert. */
export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}
