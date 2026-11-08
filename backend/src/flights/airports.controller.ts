import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators';
import { ApiErrors } from '../common/api-errors';
import { Page } from '../common/pagination';
import { AirportsPageDto, ListAirportsQueryDto } from './dto/airport.dto';
import {
  AirportView,
  REFERENCE_DATA,
  ReferenceDataPort,
} from './flights.ports';

/** FLT-02: the seeded airport list is read-only, so there are no write routes. */
@ApiTags('Airports')
@Controller('airports')
export class AirportsController {
  constructor(
    @Inject(REFERENCE_DATA) private readonly referenceData: ReferenceDataPort,
  ) {}

  @Get()
  @Public()
  @ApiOperation({
    summary: 'List the predefined airports (FLT-02)',
    description:
      'Open to guests. q matches the IATA code, airport name or city name. 10 per page.',
  })
  @ApiOkResponse({ type: AirportsPageDto })
  @ApiErrors({ 400: 'Invalid page or unknown query field' })
  list(@Query() query: ListAirportsQueryDto): Promise<Page<AirportView>> {
    return this.referenceData.listAirports({ q: query.q, page: query.page });
  }
}
