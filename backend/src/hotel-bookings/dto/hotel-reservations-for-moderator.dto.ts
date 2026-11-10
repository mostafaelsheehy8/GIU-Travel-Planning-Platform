import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import {
  BOOKING_STATUSES,
  BookingStatus,
} from '../../integration/integration.ports';

/** HTL-22: `?status=&page=`. Every status is listed unless one is chosen. */
export class ModeratorReservationsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: BOOKING_STATUSES })
  @IsOptional()
  @IsIn(BOOKING_STATUSES)
  status?: BookingStatus;
}

/**
 * HTL-22 "guest". Member 5's decisions: the name and email (so the hotel can
 * contact the guest), and the real name even if the account was deactivated,
 * because a reservation is a private record, not public content (ACC-12).
 */
export class ReservationGuestDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null if the user no longer exists',
  })
  name!: string | null;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;
}

export class ModeratorReservationRoomDto {
  @ApiProperty({ example: '101' })
  name!: string;

  @ApiProperty({ example: 'Double' })
  type!: string;

  @ApiProperty()
  adults!: number;

  @ApiProperty({ type: [Number] })
  childAges!: number[];
}

/** HTL-22: one reservation for the hotel's moderator (guest, dates, status). */
export class ModeratorReservationDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, nullable: true, example: 'HTL-7K2Q9A' })
  reference!: string | null;

  @ApiProperty({ enum: BOOKING_STATUSES })
  status!: BookingStatus;

  @ApiProperty({ type: ReservationGuestDto })
  guest!: ReservationGuestDto;

  @ApiProperty({ example: '2026-12-01' })
  checkIn!: string;

  @ApiProperty({ example: '2026-12-04' })
  checkOut!: string;

  @ApiProperty({ example: 3 })
  nights!: number;

  @ApiProperty({ type: [ModeratorReservationRoomDto] })
  rooms!: ModeratorReservationRoomDto[];

  @ApiProperty({ description: 'Adults and children in all rooms' })
  guestCount!: number;
}

export class ModeratorReservationsPageDto {
  @ApiProperty({ type: [ModeratorReservationDto] })
  data!: ModeratorReservationDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}
