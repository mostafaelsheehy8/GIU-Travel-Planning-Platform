import { Controller, Get, Param } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { RefundResponseDto } from './dto/refund.dto';
import { RefundsService } from './refunds.service';

/** PAY-03 route, as listed in specification section 8.7. */
@ApiTags('Payments')
@ApiCookieAuth()
@Roles(Role.USER)
@Controller('refunds')
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Get(':id')
  @ApiOperation({ summary: 'Get my refund and its status (PAY-03)' })
  @ApiParam({ name: 'id', description: 'Refund id' })
  @ApiOkResponse({ type: RefundResponseDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or not your refund',
    404: 'Refund not found',
  })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<RefundResponseDto> {
    return this.refunds.findOne(user, id);
  }
}
