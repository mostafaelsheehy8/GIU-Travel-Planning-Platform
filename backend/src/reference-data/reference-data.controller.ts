import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators';
import { ApiErrors } from '../common/api-errors';
import {
  CityDto,
  CountryDto,
  CurrencyDto,
  ListCitiesQueryDto,
} from './dto/reference.dto';
import {
  CityView,
  CountryView,
  CurrencyView,
  ReferenceDataService,
} from './reference-data.service';

/**
 * GEN-12: the seeded countries, cities and currencies, read-only and open to
 * guests like `GET /api/airports` (FLT-02, Member 2's route, not repeated
 * here). The lists are small, so they are returned whole, not paged.
 */
@ApiTags('Reference data')
@Controller()
export class ReferenceDataController {
  constructor(private readonly referenceData: ReferenceDataService) {}

  @Get('countries')
  @Public()
  @ApiOperation({
    summary: 'List the predefined countries (GEN-12)',
    description:
      'Open to guests. Every country in the reference data, sorted by name.',
  })
  @ApiOkResponse({ type: [CountryDto] })
  listCountries(): Promise<CountryView[]> {
    return this.referenceData.listCountries();
  }

  @Get('cities')
  @Public()
  @ApiOperation({
    summary: 'List the predefined cities (GEN-12)',
    description:
      "Open to guests. Every city in the reference data, sorted by name. countryCode keeps only that country's cities.",
  })
  @ApiOkResponse({ type: [CityDto] })
  @ApiErrors({ 400: 'Malformed countryCode, or unknown query field' })
  listCities(@Query() query: ListCitiesQueryDto): Promise<CityView[]> {
    return this.referenceData.listCities(query.countryCode);
  }

  @Get('currencies')
  @Public()
  @ApiOperation({
    summary: 'List the supported currencies (GEN-12)',
    description:
      'Open to guests. The distinct currencies of the reference countries, sorted by code.',
  })
  @ApiOkResponse({ type: [CurrencyDto] })
  listCurrencies(): Promise<CurrencyView[]> {
    return this.referenceData.listCurrencies();
  }
}
