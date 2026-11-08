import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators';
import {
  ApiErrors,
  NOT_ADMIN,
  NOT_INTEGRATED,
  NOT_LOGGED_IN,
} from '../common/api-errors';
import { Role } from '../users/user.enums';
import {
  CreateHotelDto,
  HotelResponseDto,
  toHotelResponse,
} from './dto/hotel.dto';
import { HotelsService } from './hotels.service';

/**
 * The single controller for /api/hotels. Member 5's GET routes (search, :id,
 * rooms/available, reservations, reviews) are added here too, calling his
 * service; static routes go before :id. See docs/api/HOTELS-DESIGN.md section 5.
 */
@ApiTags('Hotels')
@Controller('hotels')
export class HotelsController {
  constructor(private readonly hotels: HotelsService) {}

  @Post()
  @Roles(Role.ADMIN)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Create a hotel profile (HTL-01)' })
  @ApiCreatedResponse({ type: HotelResponseDto })
  @ApiErrors({
    400: 'A field failed validation, or cityId is not in the reference data',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
    501: NOT_INTEGRATED,
  })
  async create(@Body() dto: CreateHotelDto): Promise<HotelResponseDto> {
    return toHotelResponse(await this.hotels.create(dto));
  }
}
