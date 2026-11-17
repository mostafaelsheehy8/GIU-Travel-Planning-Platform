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
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { BudgetEntryView } from './budget.views';
import { BudgetsService } from './budgets.service';
import { UpdateBudgetEntryDto } from './dto/budget.dto';

const NOT_OWNER = 'Not your itinerary, or a password change is required';
const NOT_FOUND = 'Budget entry not found';

/**
 * The single controller for /api/budgets (Member 7). Budget entries are added
 * through POST /api/itineraries/:id/days/:dayId/budgets, in the itineraries
 * controller, and listed in the itinerary detail and the budget summary.
 */
@ApiTags('Itineraries')
@ApiCookieAuth()
@Controller('budgets')
export class BudgetsController {
  constructor(private readonly budgets: BudgetsService) {}

  @Patch(':id')
  @ApiOperation({
    summary: 'Edit a budget entry (ITN-14)',
    description: 'Send only the fields to change: category, amount, currency.',
  })
  @ApiParam({ name: 'id', description: 'Budget entry id' })
  @ApiOkResponse({ type: BudgetEntryView })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, or the currency is not supported',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateBudgetEntryDto,
  ): Promise<BudgetEntryView> {
    return this.budgets.updateEntry(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a budget entry (ITN-14)' })
  @ApiParam({ name: 'id', description: 'Budget entry id' })
  @ApiNoContentResponse({ description: 'Budget entry deleted' })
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
    await this.budgets.removeEntry(user, id);
  }
}
