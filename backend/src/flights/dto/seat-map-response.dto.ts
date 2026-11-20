import { ApiProperty } from '@nestjs/swagger';
import { CabinClass, FlightStatus } from '../flight.enums';
import type { SeatStatus } from '../seat-map';

const SEAT_STATUSES: SeatStatus[] = ['free', 'held', 'booked'];

/** FLT-28: one seat of the map. */
export class SeatMapSeatDto {
  @ApiProperty({ example: '12C', description: 'Row number, then the letter' })
  seat!: string;

  @ApiProperty({
    enum: SEAT_STATUSES,
    example: 'free',
    description:
      'free; held by a booking awaiting payment; or booked (paid). Who holds a seat is never shown.',
  })
  status!: SeatStatus;
}

/** FLT-28: one row of the map. The last row can have fewer seats. */
export class SeatMapRowDto {
  @ApiProperty({ example: 12, description: 'Rows start at 1 in each cabin' })
  row!: number;

  @ApiProperty({ type: [SeatMapSeatDto] })
  seats!: SeatMapSeatDto[];
}

/** FLT-28: GET /api/flights/:id/seats?cabinId= */
export class SeatMapResponseDto {
  @ApiProperty({ example: '6650f1c2a1b2c3d4e5f60718' })
  flightId!: string;

  @ApiProperty({ enum: FlightStatus })
  flightStatus!: FlightStatus;

  @ApiProperty({ example: '6650f1c2a1b2c3d4e5f60719' })
  cabinId!: string;

  @ApiProperty({ enum: CabinClass })
  cabinClass!: CabinClass;

  @ApiProperty({ example: 100 })
  totalSeats!: number;

  @ApiProperty({
    example: ['A', 'B', 'C', 'D', 'E', 'F'],
    description:
      'Seat letters of each row: A-F for Economy and Premium Economy, A-D for Business and First',
  })
  letters!: string[];

  @ApiProperty({ type: [SeatMapRowDto] })
  rows!: SeatMapRowDto[];
}
