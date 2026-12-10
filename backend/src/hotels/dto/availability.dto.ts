import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsMongoId,
  ValidateBy,
  ValidateIf,
  ValidationOptions,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { todayInPlatformZone } from '../../common/time';
import { BookingStatus } from '../../integration/integration.ports';
import { isCalendarDate, nightCount } from '../date-ranges';
import { NIGHT_STATUSES, NightStatus } from '../room-status';

/** "YYYY-MM-DD", a real calendar date. */
function IsCalendarDate(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isCalendarDate',
      validator: {
        validate: (value) => isCalendarDate(value),
        defaultMessage: (args) =>
          `${args?.property} must be a date in YYYY-MM-DD format`,
      },
    },
    options,
  );
}

/** Not before today in Africa/Cairo (team decision for date-only rules). */
function IsNotBeforeToday(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isNotBeforeToday',
      validator: {
        validate: (value) =>
          typeof value !== 'string' || value >= todayInPlatformZone(),
        defaultMessage: (args) => `${args?.property} cannot be in the past`,
      },
    },
    options,
  );
}

/** After the object's startDate. Dates in YYYY-MM-DD compare as strings. */
function IsAfterStartDate(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isAfterStartDate',
      validator: {
        validate: (value, args) => {
          const { startDate } = args?.object as { startDate?: unknown };
          return (
            typeof value !== 'string' ||
            typeof startDate !== 'string' ||
            value > startDate
          );
        },
        defaultMessage: () =>
          'endDate must be after startDate (endDate is the first night not included)',
      },
    },
    options,
  );
}

/**
 * Nights [startDate, endDate): endDate is the first night NOT included, the
 * same as a stay's check-out date. Example: 2026-12-01 to 2026-12-03 covers
 * the nights of the 1st and the 2nd. Ranges cannot start in the past.
 */
export class NightRangeDto {
  /** First night, "YYYY-MM-DD", not before today. */
  @IsCalendarDate()
  @IsNotBeforeToday()
  startDate!: string;

  /** First night NOT included, "YYYY-MM-DD", after startDate. */
  @IsCalendarDate()
  @IsAfterStartDate()
  endDate!: string;
}

/** HTL-08: at most this many nights per request (team decision). */
export const MAX_STATUS_NIGHTS = 92;

/** `to` is at most MAX_STATUS_NIGHTS nights after `from`. */
function IsWithinStatusLimit(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isWithinStatusLimit',
      validator: {
        validate: (value, args) => {
          const { from } = args?.object as { from?: unknown };
          if (!isCalendarDate(value) || !isCalendarDate(from)) return true;
          return nightCount(from, value) <= MAX_STATUS_NIGHTS;
        },
        defaultMessage: () =>
          `to can be at most ${MAX_STATUS_NIGHTS} nights after from`,
      },
    },
    options,
  );
}

/** After the object's `from`. */
function IsAfterFrom(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isAfterFrom',
      validator: {
        validate: (value, args) => {
          const { from } = args?.object as { from?: unknown };
          return (
            typeof value !== 'string' ||
            typeof from !== 'string' ||
            value > from
          );
        },
        defaultMessage: () =>
          'to must be after from (to is the first night not included)',
      },
    },
    options,
  );
}

/**
 * HTL-08: nights [from, to), at most 92 of them. Past dates are allowed, so
 * a moderator can look back at earlier nights.
 */
export class RoomStatusQueryDto extends PageQueryDto {
  /** First night, "YYYY-MM-DD". */
  @IsCalendarDate()
  from!: string;

  /** First night NOT included, "YYYY-MM-DD"; at most 92 nights after `from`. */
  @IsCalendarDate()
  @IsAfterFrom()
  @IsWithinStatusLimit()
  to!: string;
}

export class NightStatusDto {
  /** The night, "YYYY-MM-DD". */
  date!: string;

  /**
   * Available, Booked, Blocked, or Not bookable (outside every bookable
   * range). If several apply, Booked wins, then Blocked, then Not bookable.
   */
  @ApiProperty({ enum: NIGHT_STATUSES })
  status!: NightStatus;

  /** Booked only: the reservation reference; null while waiting for payment. */
  @ApiPropertyOptional({ type: String, nullable: true })
  reference?: string | null;

  /** Booked only. Completed is a past stay. */
  @ApiPropertyOptional({ enum: ['Confirmed', 'Completed', 'Pending Payment'] })
  reservationStatus?: BookingStatus;

  /** Blocked only: pass it to action "unblock" to remove the block. */
  blockId?: string;
}

export class RoomStatusDto {
  roomId!: string;
  name!: string;
  type!: string;
  /** False for a deactivated room (excluded from search). */
  isActive!: boolean;
  /** One entry per night in [from, to). */
  nights!: NightStatusDto[];
}

/** One page of rooms (10, sorted by name), each with its nights. */
export class RoomStatusPageDto {
  from!: string;
  to!: string;
  data!: RoomStatusDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}

/** HTL-04: a new bookable range. It must not overlap the room's other ranges. */
export class AddAvailabilityDto extends NightRangeDto {}

export const AVAILABILITY_ACTIONS = [
  'removeRange',
  'block',
  'unblock',
] as const;
export type AvailabilityAction = (typeof AVAILABILITY_ACTIONS)[number];

const usesDates = (dto: UpdateAvailabilityDto) => dto.action !== 'unblock';
const isUnblock = (dto: UpdateAvailabilityDto) => dto.action === 'unblock';

/**
 * HTL-06, audit #13: the longest block, in nights (team decision; the
 * workbook sets no maximum). A block writes one room-night lock per night,
 * so without a limit one request could write tens of thousands of documents.
 * A longer closure is covered by several blocks back to back.
 */
export const MAX_BLOCK_NIGHTS = 365;

/** For action "block": endDate is at most MAX_BLOCK_NIGHTS nights after startDate. */
function IsWithinBlockLimit(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isWithinBlockLimit',
      validator: {
        validate: (value, args) => {
          const { action, startDate } = args?.object as {
            action?: unknown;
            startDate?: unknown;
          };
          if (action !== 'block') return true;
          // Malformed dates are reported by the other validators.
          if (!isCalendarDate(value) || !isCalendarDate(startDate)) return true;
          return nightCount(startDate, value) <= MAX_BLOCK_NIGHTS;
        },
        defaultMessage: () =>
          `A block can be at most ${MAX_BLOCK_NIGHTS} nights; add several blocks for a longer closure`,
      },
    },
    options,
  );
}

/**
 * HTL-05 and HTL-06.
 * - removeRange (startDate, endDate): those nights stop being bookable.
 *   Refused (409) if a Confirmed reservation or an unexpired hold has any.
 * - block (startDate, endDate): those nights cannot be booked. Refused (409)
 *   if a Confirmed reservation, an unexpired hold or another block has any.
 * - unblock (blockId): removes a block, so its nights can be booked again.
 */
export class UpdateAvailabilityDto {
  @IsIn(AVAILABILITY_ACTIONS)
  action!: AvailabilityAction;

  /** removeRange and block: first night, "YYYY-MM-DD", not before today. */
  @ValidateIf(usesDates)
  @IsCalendarDate()
  @IsNotBeforeToday()
  startDate?: string;

  /**
   * removeRange and block: first night NOT included, after startDate. For
   * block, at most 365 nights after startDate (audit #13).
   */
  @ValidateIf(usesDates)
  @IsCalendarDate()
  @IsAfterStartDate()
  @IsWithinBlockLimit()
  endDate?: string;

  /** unblock: the block's id, from the room's `blocks` list. */
  @ValidateIf(isUnblock)
  @IsMongoId()
  blockId?: string;
}
