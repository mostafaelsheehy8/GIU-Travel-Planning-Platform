import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  Roles,
} from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import {
  CreatePaymentDto,
  PaymentDto,
  PaymentSessionDto,
} from './dto/payment.dto';
import { PaymentWebhookService } from './payment-webhook.service';
import { PaymentsService } from './payments.service';

const NOT_YOURS = 'Not a registered user, or not your payment';

/**
 * PAY-01 routes, as listed in specification section 8.7. Roles are set per
 * route because the webhook is public: Stripe sends no login cookie.
 */
@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly webhook: PaymentWebhookService,
  ) {}

  @Post()
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Start paying for a Pending Payment booking (PAY-01)',
    description:
      'Returns a Stripe client secret for Stripe Elements. Card details go ' +
      'from the browser to Stripe and never reach this API. The booking is ' +
      'confirmed only after the Stripe webhook verifies the payment. ' +
      'FLT-27 (bonus): with `changeId`, pays the fare difference of a ' +
      'pending flight change on that booking instead; the change is applied ' +
      'when the webhook verifies it.',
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
    503: 'Stripe is not configured',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePaymentDto,
  ): Promise<PaymentSessionDto> {
    return this.payments.create(
      user,
      dto.bookingType,
      dto.bookingId,
      dto.changeId,
    );
  }

  // Declared before the :id routes.
  @Post('webhook')
  @Public()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Stripe webhook: verifies and applies payment events (PAY-01)',
    description:
      'Called by Stripe only. The Stripe-Signature header is checked against ' +
      'the raw body. A verified payment_intent.succeeded confirms the ' +
      'booking; if its hold already ended, the payment is refunded instead. ' +
      'Repeated events are acknowledged once.',
  })
  @ApiHeader({ name: 'stripe-signature', required: true })
  @ApiOkResponse({ description: 'Event received' })
  @ApiErrors({
    400: 'Missing or invalid Stripe signature',
    503: 'STRIPE_WEBHOOK_SECRET is not configured',
  })
  handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ): Promise<{ received: true }> {
    return this.webhook.handle(req.rawBody, signature);
  }

  @Post(':id/retry')
  @Roles(Role.USER)
  @ApiCookieAuth()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Pay again after a failed attempt, while the hold lasts (PAY-01)',
  })
  @ApiParam({ name: 'id', description: 'Payment id' })
  @ApiOkResponse({ type: PaymentSessionDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_YOURS,
    404: 'Payment not found, or the airline or hotel does not exist',
    409: 'Already paid, hold expired, cancelled, or provider deactivated',
    503: 'Stripe is not configured',
  })
  retry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<PaymentSessionDto> {
    return this.payments.retry(user, id);
  }

  @Get(':id')
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Get my payment and its status (PAY-01)' })
  @ApiParam({ name: 'id', description: 'Payment id' })
  @ApiOkResponse({ type: PaymentDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_YOURS,
    404: 'Payment not found',
  })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<PaymentDto> {
    return this.payments.findOne(user, id);
  }
}
