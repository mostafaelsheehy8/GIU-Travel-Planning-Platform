import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { HISTORY_GROUPS, HistoryGroup } from '../rules/grouping';

/**
 * HTL-20: `?group=Upcoming|Past|Cancelled&page=1`, the same query as Member
 * 3's GET /api/flight-bookings. Expired reservations are in no group.
 */
export class HotelReservationQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: HISTORY_GROUPS, default: 'Upcoming' })
  @IsIn(HISTORY_GROUPS)
  group: HistoryGroup = 'Upcoming';
}
