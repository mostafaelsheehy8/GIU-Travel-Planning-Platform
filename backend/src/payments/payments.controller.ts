import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_INTEGRATED, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import {
  CreatePaymentDto,
  PaymentDto,
  PaymentSessionDto,
} from './dto/payment.dto';
import { PaymentsService } from './payments.service';

/** PAY-01 routes, as listed in specification section 8.7. */
@ApiTags('Payments')
@ApiCookieAuth()
@Roles(Role.USER)
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @ApiOperation({
    summary: 'Start paying for a Pending Payment booking (PAY-01)',
    description:
      'Returns a Stripe client secret for Stripe Elements. Card details go ' +
      'from the browser to Stripe and never reach this API. The booking is ' +
      'confirmed only after the Stripe webhook verifies the payment.',
  })
  @ApiCreatedResponse({ type: PaymentSessionDto })
  @ApiErrors({
    400: 'Invalid booking type or id',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or not your booking',
    404: 'Booking not found, or the airline or hotel does not exist',
    409:
      'Not awaiting payment, hold expired, policies not accepted, provider ' +
      'deactivated, or a payment already started',
    501: NOT_INTEGRATED,
    503: 'Stripe is not configured',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePaymentDto,
  ): Promise<PaymentSessionDto> {
    return this.payments.create(user, dto.bookingType, dto.bookingId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get my payment and its status (PAY-01)' })
  @ApiParam({ name: 'id', description: 'Payment id' })
  @ApiOkResponse({ type: PaymentDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or not your payment',
    404: 'Payment not found',
  })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<PaymentDto> {
    return this.payments.findOne(user, id);
  }
}
