import { Module } from '@nestjs/common';
import { STRIPE_GATEWAY, StripeApiGateway } from './stripe.gateway';

/** One Stripe gateway shared by payments and refunds. */
@Module({
  providers: [{ provide: STRIPE_GATEWAY, useClass: StripeApiGateway }],
  exports: [STRIPE_GATEWAY],
})
export class StripeModule {}
