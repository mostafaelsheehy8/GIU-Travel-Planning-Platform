import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { Page, PageQueryDto } from '../../common/pagination';
import { FlightStatus } from '../flight.enums';
import { FlightResponseDto } from './flight-response.dto';

/**
 * Query of GET /api/airlines/:id/flights: the airline moderator's own
 * flights (FLT-03, FLT-05, FLT-06, FLT-30), 10 per page (GEN-05).
 */
export class ListAirlineFlightsQueryDto extends PageQueryDto {
  /** Only flights with this status; all statuses when left out. */
  @ApiPropertyOptional({ enum: FlightStatus, enumName: 'FlightStatus' })
  @IsOptional()
  @IsEnum(FlightStatus)
  status?: FlightStatus;
}

/** Swagger's view of the shared Page<FlightResponseDto> for this route. */
export class AirlineFlightsPageDto implements Page<FlightResponseDto> {
  @ApiProperty({ type: [FlightResponseDto] })
  data!: FlightResponseDto[];
  page!: number;
  @ApiProperty({ example: 10 })
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
