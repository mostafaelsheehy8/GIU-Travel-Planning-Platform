import { Equals } from 'class-validator';

export class BookingConfirmationDto {
  @Equals(true)
  confirm!: boolean;
}
