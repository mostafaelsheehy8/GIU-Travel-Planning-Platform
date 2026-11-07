import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PoliciesController } from './policies.controller';
import { Payment, PaymentSchema } from './schemas/payment.schema';
import {
  PolicyAcceptance,
  PolicyAcceptanceSchema,
} from './schemas/policy-acceptance.schema';
import { STRIPE_GATEWAY, StripeApiGateway } from './stripe.gateway';

/**
 * PAY-01, PAY-02 (Member 6). Reaches the booking modules only through the
 * FLIGHT_PAYMENT_TARGET and HOTEL_PAYMENT_TARGET tokens (payment.ports.ts).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Payment.name, schema: PaymentSchema },
      { name: PolicyAcceptance.name, schema: PolicyAcceptanceSchema },
    ]),
  ],
  controllers: [PoliciesController, PaymentsController],
  providers: [
    PaymentsService,
    { provide: STRIPE_GATEWAY, useClass: StripeApiGateway },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
