import { BOOKING_STATUSES } from '../../integration/integration.ports';
import type {
  BookingStatus,
  BookingType,
} from '../../integration/integration.ports';
import { ApiProperty } from '@nestjs/swagger';

class NamedRefDto {
  id!: string;
  name!: string;
}

class BookingDatesDto {
  start!: Date;
  end?: Date;
}

class BookingAmountDto {
  value!: number;
  currency!: string;
}

export class AdminBookingRowDto {
  id!: string;

  /** Null until the booking is Confirmed. */
  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;

  @ApiProperty({ enum: ['flight', 'hotel'] })
  type!: BookingType;

  user!: NamedRefDto;
  provider!: NamedRefDto;
  dates!: BookingDatesDto;
  amount!: BookingAmountDto;

  @ApiProperty({ enum: BOOKING_STATUSES })
  status!: BookingStatus;
}

export class AdminBookingsPageDto {
  data!: AdminBookingRowDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
