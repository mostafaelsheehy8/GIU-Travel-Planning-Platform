import { IsIn } from 'class-validator';
import { PageQueryDto } from '../common/pagination';
import { BookingGroup } from './flight-bookings.service';

export class FlightBookingQueryDto extends PageQueryDto {
  @IsIn(['Upcoming', 'Past', 'Cancelled'])
  group: BookingGroup = 'Upcoming';
}
