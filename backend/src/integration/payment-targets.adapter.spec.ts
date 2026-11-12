import type { ModuleRef } from '@nestjs/core';
import type { PaymentTarget } from './payment.ports';
import { LazyPaymentTarget } from './payment-targets.adapter';

class RealTarget implements PaymentTarget {
  getPayable = jest.fn().mockResolvedValue(null);
  confirmPaid = jest.fn().mockResolvedValue('confirmed');
  expireHolds = jest.fn().mockResolvedValue(['b1']);
  getPolicies = jest.fn().mockResolvedValue([]);
  findUserIdsWithUpcomingConfirmedBookings = jest
    .fn()
    .mockResolvedValue(['u1']);
}

describe('LazyPaymentTarget', () => {
  let real: RealTarget;
  let get: jest.Mock;
  let target: LazyPaymentTarget;

  beforeEach(() => {
    real = new RealTarget();
    get = jest.fn().mockReturnValue(real);
    target = new LazyPaymentTarget({ get } as unknown as ModuleRef, RealTarget);
  });

  it('does not look the booking service up until it is first called', () => {
    expect(get).not.toHaveBeenCalled();
  });

  it('forwards every call to the booking service with the same arguments', async () => {
    const now = new Date('2026-11-12T10:00:00Z');

    await expect(target.getPayable('b1')).resolves.toBeNull();
    await expect(target.confirmPaid('b1', 'p1')).resolves.toBe('confirmed');
    await expect(target.expireHolds(now)).resolves.toEqual(['b1']);
    await expect(target.getPolicies('b1')).resolves.toEqual([]);
    await expect(
      target.findUserIdsWithUpcomingConfirmedBookings('h1'),
    ).resolves.toEqual(['u1']);

    expect(real.getPayable).toHaveBeenCalledWith('b1');
    expect(real.confirmPaid).toHaveBeenCalledWith('b1', 'p1');
    expect(real.expireHolds).toHaveBeenCalledWith(now);
    expect(real.getPolicies).toHaveBeenCalledWith('b1');
    expect(real.findUserIdsWithUpcomingConfirmedBookings).toHaveBeenCalledWith(
      'h1',
    );
  });

  it('looks the booking service up once, across all modules', async () => {
    await target.getPayable('b1');
    await target.expireHolds(new Date());

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(RealTarget, { strict: false });
  });
});
