import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RefundsModule } from '../refunds/refunds.module';
import { HoldExpiryWorker } from './hold-expiry.worker';
import { PaymentTargets } from './payment-targets';
import { PaymentWebhookService } from './payment-webhook.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PoliciesController } from './policies.controller';
import { Payment, PaymentSchema } from './schemas/payment.schema';
import {
  PolicyAcceptance,
  PolicyAcceptanceSchema,
} from './schemas/policy-acceptance.schema';
import {
  ProcessedStripeEvent,
  ProcessedStripeEventSchema,
} from './schemas/stripe-event.schema';
import { StripeModule } from './stripe.module';

/**
 * PAY-01, PAY-02 and the GEN-11 hold-expiry job (Member 6). Reaches the
 * booking modules only through FLIGHT_PAYMENT_TARGET and HOTEL_PAYMENT_TARGET.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Payment.name, schema: PaymentSchema },
      { name: PolicyAcceptance.name, schema: PolicyAcceptanceSchema },
      { name: ProcessedStripeEvent.name, schema: ProcessedStripeEventSchema },
    ]),
    StripeModule,
    RefundsModule,
  ],
  controllers: [PoliciesController, PaymentsController],
  providers: [
    PaymentsService,
    PaymentWebhookService,
    PaymentTargets,
    HoldExpiryWorker,
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
