import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import type { BookingType } from '../../integration/integration.ports';

/** BON-01: `GET /api/admin/analytics/providers`. */
export class ProviderAnalyticsQueryDto extends PageQueryDto {
  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-01',
    description:
      'First day of the period (inclusive), by booking start date: departure or check-in.',
  })
  @Type(() => Date)
  @IsDate()
  from!: Date;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-31',
    description:
      'Last day of the period (inclusive). A date without a time covers that whole day (UTC).',
  })
  @Type(() => Date)
  @IsDate()
  to!: Date;

  @ApiPropertyOptional({
    enum: ['flight', 'hotel'],
    description: 'Only airlines (flight) or only hotels (hotel).',
  })
  @IsOptional()
  @IsIn(['flight', 'hotel'])
  type?: BookingType;
}

/** The airline (type flight) or hotel (type hotel). */
export class AnalyticsProviderDto {
  @ApiProperty({ enum: ['flight', 'hotel'] })
  type!: BookingType;

  id!: string;

  /** Empty if the airline or hotel record no longer exists. */
  name!: string;
}

/** Counts and revenue for one provider, or for the whole period. */
class AnalyticsCountsDto {
  @ApiProperty({ description: 'Confirmed + Completed + Cancelled.' })
  bookings!: number;

  confirmed!: number;
  completed!: number;
  cancelled!: number;

  @ApiProperty({
    description:
      'Total of the Confirmed and Completed bookings, in cents of USD. Cancelled bookings are counted but add nothing.',
  })
  revenue!: number;
}

export class ProviderAnalyticsRowDto extends AnalyticsCountsDto {
  @ApiProperty({ type: AnalyticsProviderDto })
  provider!: AnalyticsProviderDto;
}

export class AnalyticsTotalsDto extends AnalyticsCountsDto {
  @ApiProperty({ example: 'USD' })
  currency!: string;
}

export class ProviderAnalyticsPageDto {
  @ApiProperty({ type: [ProviderAnalyticsRowDto] })
  data!: ProviderAnalyticsRowDto[];

  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}

export class ProviderAnalyticsDto {
  @ApiProperty({ description: 'Start of the period, as used.' })
  from!: Date;

  @ApiProperty({
    description:
      'End of the period, as used: a date-only value becomes the last millisecond of that day.',
  })
  to!: Date;

  @ApiProperty({
    type: AnalyticsTotalsDto,
    description: 'For every provider in the period, not only this page.',
  })
  totals!: AnalyticsTotalsDto;

  @ApiProperty({
    type: ProviderAnalyticsPageDto,
    description:
      'Providers with at least one counted booking in the period, by revenue then number of bookings, 10 per page.',
  })
  providers!: ProviderAnalyticsPageDto;
}
