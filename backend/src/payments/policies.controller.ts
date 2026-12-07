import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { Role } from '../users/user.enums';
import {
  AcceptPoliciesDto,
  BookingParamsDto,
  BookingPoliciesDto,
  PaymentDto,
  PaymentLookupQueryDto,
} from './dto/payment.dto';
import { PaymentsService } from './payments.service';

const NOT_OWNER = 'Not a registered user, or not your booking';

/** PAY-02 routes, as listed in specification section 8.7. */
@ApiTags('Payments')
@ApiCookieAuth()
@Roles(Role.USER)
@Controller('bookings')
export class PoliciesController {
  constructor(private readonly payments: PaymentsService) {}

  @Get(':type/:id/policies')
  @ApiOperation({
    summary: 'Show the provider policies before payment (PAY-02)',
  })
  @ApiOkResponse({ type: BookingPoliciesDto })
  @ApiErrors({
    400: 'Invalid booking type or id',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Booking not found',
  })
  getPolicies(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: BookingParamsDto,
  ): Promise<BookingPoliciesDto> {
    return this.payments.getPolicies(user, params.type, params.id);
  }

  @Get(':type/:id/payment')
  @ApiOperation({
    summary: 'Get the payment already started for my booking (PAY-01)',
    description:
      'Lets the payment page resume after a reload: a Pending or Failed ' +
      'payment is continued with POST /api/payments/:id/retry. 404 means ' +
      'no payment has started yet, so the page starts one with ' +
      'POST /api/payments. FLT-27 (bonus): with `changeId`, returns the ' +
      'payment of that pending flight change on this booking instead.',
  })
  @ApiOkResponse({ type: PaymentDto })
  @ApiErrors({
    400: 'Invalid booking type, id or changeId',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Booking or change not found, or no payment has started for it',
  })
  getPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: BookingParamsDto,
    @Query() query: PaymentLookupQueryDto,
  ): Promise<PaymentDto> {
    return this.payments.findForBooking(
      user,
      params.type,
      params.id,
      query.changeId,
    );
  }

  @Post(':type/:id/accept-policies')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Accept the provider policies; required before payment (PAY-02)',
  })
  @ApiOkResponse({
    type: BookingPoliciesDto,
    description: 'Accepted; accepting again keeps the first time',
  })
  @ApiErrors({
    400: 'accepted is not true, or invalid booking type or id',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Booking not found',
    409: 'The booking is not awaiting payment, or its hold has expired',
  })
  acceptPolicies(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: BookingParamsDto,
    @Body() _dto: AcceptPoliciesDto,
  ): Promise<BookingPoliciesDto> {
    return this.payments.acceptPolicies(user, params.type, params.id);
  }
}
