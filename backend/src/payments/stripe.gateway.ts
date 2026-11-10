import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

export const STRIPE_GATEWAY = Symbol('STRIPE_GATEWAY');

export interface StripePaymentIntent {
  id: string;
  /** Lets the frontend's Stripe Elements finish the payment. Never stored. */
  clientSecret: string;
  status: Stripe.PaymentIntent.Status;
}

export interface StripeRefund {
  id: string;
  status: string;
}

/**
 * The only Stripe calls the backend makes. Card details are entered in Stripe
 * Elements in the browser and go straight to Stripe (PAY-01); the backend only
 * manages PaymentIntents and refunds, and verifies webhooks.
 */
export interface StripeGateway {
  createPaymentIntent(input: {
    amount: number;
    currency: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<StripePaymentIntent>;
  retrievePaymentIntent(id: string): Promise<StripePaymentIntent>;
  /** Returns the intent's final status: `canceled`, or `succeeded` if it was paid first. */
  cancelPaymentIntent(id: string): Promise<Stripe.PaymentIntent.Status>;
  createRefund(input: {
    paymentIntentId: string;
    amount: number;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<StripeRefund>;
  /** Checks the Stripe-Signature header against the raw body; throws 400 if it does not match. */
  constructWebhookEvent(rawBody: Buffer, signature: string): Stripe.Event;
}

/** Stripe in test mode, configured from STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET. */
@Injectable()
export class StripeApiGateway implements StripeGateway {
  private client?: Stripe;

  constructor(private readonly config: ConfigService) {}

  async createPaymentIntent(input: {
    amount: number;
    currency: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<StripePaymentIntent> {
    const intent = await this.stripe().paymentIntents.create(
      {
        amount: input.amount,
        currency: input.currency.toLowerCase(),
        metadata: input.metadata,
        automatic_payment_methods: { enabled: true },
      },
      { idempotencyKey: input.idempotencyKey },
    );
    return toIntent(intent);
  }

  async retrievePaymentIntent(id: string): Promise<StripePaymentIntent> {
    return toIntent(await this.stripe().paymentIntents.retrieve(id));
  }

  async cancelPaymentIntent(id: string): Promise<Stripe.PaymentIntent.Status> {
    try {
      return (await this.stripe().paymentIntents.cancel(id)).status;
    } catch (error) {
      // Already canceled or already paid: report where it ended up.
      if (
        error instanceof Stripe.errors.StripeInvalidRequestError &&
        error.code === 'payment_intent_unexpected_state'
      ) {
        return (await this.stripe().paymentIntents.retrieve(id)).status;
      }
      throw error;
    }
  }

  async createRefund(input: {
    paymentIntentId: string;
    amount: number;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<StripeRefund> {
    const refund = await this.stripe().refunds.create(
      {
        payment_intent: input.paymentIntentId,
        amount: input.amount,
        metadata: input.metadata,
      },
      { idempotencyKey: input.idempotencyKey },
    );
    return { id: refund.id, status: refund.status ?? 'pending' };
  }

  constructWebhookEvent(rawBody: Buffer, signature: string): Stripe.Event {
    const secret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!secret || !secret.startsWith('whsec_')) {
      throw new ServiceUnavailableException(
        'Payments are not configured: set STRIPE_WEBHOOK_SECRET',
      );
    }
    try {
      return Stripe.webhooks.constructEvent(rawBody, signature, secret);
    } catch {
      throw new BadRequestException('Invalid Stripe signature');
    }
  }

  /** Created on first use, so the app starts without Stripe keys. */
  private stripe(): Stripe {
    if (!this.client) {
      const key = this.config.get<string>('STRIPE_SECRET_KEY');
      if (!key || !key.startsWith('sk_test_')) {
        // Test mode only (specification 6.4); a live key is never used.
        throw new ServiceUnavailableException(
          'Payments are not configured: set a Stripe test key',
        );
      }
      this.client = new Stripe(key);
    }
    return this.client;
  }
}

function toIntent(intent: Stripe.PaymentIntent): StripePaymentIntent {
  if (!intent.client_secret) {
    throw new ServiceUnavailableException('Stripe returned no client secret');
  }
  return {
    id: intent.id,
    clientSecret: intent.client_secret,
    status: intent.status,
  };
}
