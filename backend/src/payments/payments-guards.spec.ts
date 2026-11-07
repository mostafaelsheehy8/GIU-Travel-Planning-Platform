import {
  NotImplementedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { ProviderStatusService } from '../integration/provider-status.service';
import { Role } from '../users/user.enums';
import { PaymentTargets } from './payment-targets';
import { PaymentsService } from './payments.service';
import { Payment } from './schemas/payment.schema';
import { PolicyAcceptance } from './schemas/policy-acceptance.schema';
import { StripeApiGateway, StripeGateway } from './stripe.gateway';

describe('PaymentsService before the booking modules are connected', () => {
  const service = new PaymentsService(
    {} as Model<Payment>,
    {} as Model<PolicyAcceptance>,
    {} as StripeGateway,
    {} as ProviderStatusService,
    new PaymentTargets(),
  );
  const user = { id: 'u1', role: Role.USER };

  it.each([
    ['flight', 'Flight bookings are not integrated yet (Member 3)'],
    ['hotel', 'Hotel reservations are not integrated yet (Member 5)'],
  ] as const)('answers 501 for %s bookings', async (type, message) => {
    const call = service.getPolicies(user, type, 'b1');
    await expect(call).rejects.toBeInstanceOf(NotImplementedException);
    await expect(call).rejects.toThrow(message);
  });
});

describe('StripeApiGateway', () => {
  const gateway = (key?: string) =>
    new StripeApiGateway({
      get: () => key,
    } as unknown as ConfigService);
  const create = (key?: string) =>
    gateway(key).createPaymentIntent({
      amount: 100,
      currency: 'USD',
      metadata: {},
      idempotencyKey: 'k',
    });

  it('answers 503 when no Stripe key is configured', async () => {
    await expect(create(undefined)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('refuses anything but a test-mode key (specification 6.4)', async () => {
    await expect(create('sk_live_123')).rejects.toThrow(
      'Payments are not configured: set a Stripe test key',
    );
  });
});
