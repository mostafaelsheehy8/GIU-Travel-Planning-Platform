import {
  IsIn,
  IsMongoId,
  ValidateBy,
  ValidateIf,
  ValidationOptions,
} from 'class-validator';
import { todayInPlatformZone } from '../../common/time';
import { isCalendarDate } from '../date-ranges';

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

  /** removeRange and block: first night NOT included, after startDate. */
  @ValidateIf(usesDates)
  @IsCalendarDate()
  @IsAfterStartDate()
  endDate?: string;

  /** unblock: the block's id, from the room's `blocks` list. */
  @ValidateIf(isUnblock)
  @IsMongoId()
  blockId?: string;
}
