import { Model } from 'mongoose';
import { PaymentTarget } from '../integration/payment.ports';
import { ProviderType } from '../users/user.enums';
import { UsersService } from '../users/users.service';
import { NotificationsService } from './notifications.service';
import { Notification } from './schemas/notification.schema';

/** Who receives provider events (ACC-15, GEN-01), with the modules faked. */
describe('NotificationsService.publish', () => {
  const insertMany = jest.fn();
  const model = { insertMany } as unknown as Model<Notification>;
  const users = {
    findModeratorIdsForProvider: jest.fn(async () => ['m1', 'shared']),
  } as unknown as UsersService;
  const target = (ids: string[]) =>
    ({
      findUserIdsWithUpcomingConfirmedBookings: jest.fn(async () => ids),
    }) as unknown as PaymentTarget;

  const recipients = () =>
    (insertMany.mock.calls[0][0] as { userId: string }[]).map((n) => n.userId);

  beforeEach(() => insertMany.mockReset());

  it('sends an account event to that account only', async () => {
    const service = new NotificationsService(model, users);
    await service.publish({ type: 'ACCOUNT_SUSPENDED', userId: 'u1' });
    expect(insertMany).toHaveBeenCalledWith([
      { userId: 'u1', type: 'ACCOUNT_SUSPENDED', data: {} },
    ]);
  });

  it("adds the hotel's customers to its moderators, once each", async () => {
    const hotels = target(['c1', 'shared']);
    const flights = target(['f1']);
    const service = new NotificationsService(model, users, flights, hotels);
    await service.publish({
      type: 'PROVIDER_DEACTIVATED',
      providerType: ProviderType.HOTEL,
      providerId: 'h1',
    });
    expect(recipients()).toEqual(['m1', 'shared', 'c1']);
    expect(
      hotels.findUserIdsWithUpcomingConfirmedBookings,
    ).toHaveBeenCalledWith('h1');
    expect(
      flights.findUserIdsWithUpcomingConfirmedBookings,
    ).not.toHaveBeenCalled();
  });

  it('uses flight bookings for an airline', async () => {
    const service = new NotificationsService(model, users, target(['f1']));
    await service.publish({
      type: 'PROVIDER_REACTIVATED',
      providerType: ProviderType.AIRLINE,
      providerId: 'a1',
    });
    expect(recipients()).toEqual(['m1', 'shared', 'f1']);
  });

  it('still notifies moderators before the booking module is connected', async () => {
    const service = new NotificationsService(model, users);
    await service.publish({
      type: 'PROVIDER_DEACTIVATED',
      providerType: ProviderType.HOTEL,
      providerId: 'h1',
    });
    expect(recipients()).toEqual(['m1', 'shared']);
  });
});
