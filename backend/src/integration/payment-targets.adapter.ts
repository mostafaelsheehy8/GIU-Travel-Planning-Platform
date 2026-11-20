import type { Type } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import type {
  ChangePayable,
  ConfirmResult,
  Payable,
  PaymentTarget,
  ProviderPolicy,
} from './payment.ports';

/**
 * Connects payments and notifications (Member 6) to a booking module
 * (Members 3 and 5) without a startup cycle.
 *
 * The booking services need NOTIFIER (NotificationsService), and
 * NotificationsService needs the payment targets, so injecting the services
 * directly would make each wait for the other. This adapter depends only on
 * ModuleRef and looks the booking service up on its first call, when every
 * provider already exists.
 */
export class LazyPaymentTarget implements PaymentTarget {
  private target?: PaymentTarget;

  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly type: Type<PaymentTarget>,
  ) {}

  getPayable(bookingId: string): Promise<Payable | null> {
    return this.resolve().getPayable(bookingId);
  }

  confirmPaid(bookingId: string, paymentId: string): Promise<ConfirmResult> {
    return this.resolve().confirmPaid(bookingId, paymentId);
  }

  expireHolds(now: Date): Promise<string[]> {
    return this.resolve().expireHolds(now);
  }

  getPolicies(bookingId: string): Promise<ProviderPolicy[]> {
    return this.resolve().getPolicies(bookingId);
  }

  findUserIdsWithUpcomingConfirmedBookings(
    providerId: string,
  ): Promise<string[]> {
    return this.resolve().findUserIdsWithUpcomingConfirmedBookings(providerId);
  }

  /** FLT-27: flights implement these; a target without them answers null. */
  async getChangePayable(changeId: string): Promise<ChangePayable | null> {
    const target = this.resolve();
    return target.getChangePayable ? target.getChangePayable(changeId) : null;
  }

  async confirmChangePaid(
    changeId: string,
    paymentId: string,
  ): Promise<ConfirmResult> {
    const target = this.resolve();
    return target.confirmChangePaid
      ? target.confirmChangePaid(changeId, paymentId)
      : 'not_payable';
  }

  private resolve(): PaymentTarget {
    // strict: false searches every module, since the booking module is not
    // imported here.
    this.target ??= this.moduleRef.get(this.type, { strict: false });
    return this.target;
  }
}
