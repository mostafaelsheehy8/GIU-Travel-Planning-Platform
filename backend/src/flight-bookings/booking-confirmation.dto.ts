import { IsBoolean } from 'class-validator';

export class BookingConfirmationDto {
  @IsBoolean()
  confirm!: boolean;
}
