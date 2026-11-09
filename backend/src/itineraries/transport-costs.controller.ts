import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Patch,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/decorators';
import { ApiErrors, NOT_INTEGRATED, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { TransportCostView } from './budget.views';
import { BudgetsService } from './budgets.service';
import { UpdateTransportCostDto } from './dto/budget.dto';

const NOT_OWNER = 'Not your itinerary, or a password change is required';
const NOT_FOUND = 'Transport cost not found';

/**
 * The single controller for /api/transport-costs (Member 7). Transport costs
 * are added through POST /api/itineraries/:id/transport-costs, in the
 * itineraries controller, and listed in the itinerary detail and the budget
 * summary.
 */
@ApiTags('Itineraries')
@ApiCookieAuth()
@Controller('transport-costs')
export class TransportCostsController {
  constructor(private readonly budgets: BudgetsService) {}

  @Patch(':id')
  @ApiOperation({
    summary: 'Edit a transport cost (ITN-16)',
    description:
      'Send only the fields to change: mode, fromCityId, toCityId, amount, currency, or dayId to count it on another day of the same itinerary.',
  })
  @ApiParam({ name: 'id', description: 'Transport cost id' })
  @ApiOkResponse({ type: TransportCostView })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, the day is not in this itinerary, a city is not in the reference data, the two cities are the same, or the currency is not supported',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
    501: NOT_INTEGRATED,
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateTransportCostDto,
  ): Promise<TransportCostView> {
    return this.budgets.updateTransportCost(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a transport cost (ITN-16)' })
  @ApiParam({ name: 'id', description: 'Transport cost id' })
  @ApiNoContentResponse({ description: 'Transport cost deleted' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    await this.budgets.removeTransportCost(user, id);
  }
}
