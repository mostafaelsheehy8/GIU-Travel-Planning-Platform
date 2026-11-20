import { Model } from 'mongoose';
import { PaymentTarget } from '../integration/payment.ports';
import { ProviderType } from '../users/user.enums';
import { UsersService } from '../users/users.service';
import { Mailer } from '../mail/mail.port';
import { notificationEmail } from './notification-email';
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

describe('NotificationsService email copies (GEN-01-B)', () => {
  const model = {
    insertMany: jest.fn(async () => []),
  } as unknown as Model<Notification>;
  const users = {
    findEmailRecipients: jest.fn(async () => [
      { id: 'u1', email: 'u1@test.local', name: 'Sara' },
    ]),
  } as unknown as UsersService;

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  it('emails each recipient a copy of the notification', async () => {
    const mailer: Mailer = { send: jest.fn(async () => undefined) };
    const service = new NotificationsService(
      model,
      users,
      undefined,
      undefined,
      mailer,
    );
    await service.notify(['u1', 'u1'], 'BOOKING_CONFIRMED', {
      bookingId: 'b1',
    });
    await flush();

    expect(users.findEmailRecipients).toHaveBeenCalledWith(['u1']);
    expect(mailer.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'u1@test.local',
        subject: 'Your booking is confirmed',
      }),
    );
  });

  it('does not fail the notification when the email fails', async () => {
    const mailer: Mailer = {
      send: jest.fn(async () => {
        throw new Error('smtp down');
      }),
    };
    const service = new NotificationsService(
      model,
      users,
      undefined,
      undefined,
      mailer,
    );
    await expect(
      service.publish({ type: 'ACCOUNT_SUSPENDED', userId: 'u1' }),
    ).resolves.toBeUndefined();
    await flush();
    expect(mailer.send).toHaveBeenCalled();
  });

  it('writes the details into the email text', () => {
    const message = notificationEmail(
      { email: 'a@test.local', name: 'Ali' },
      'FLIGHT_SCHEDULE_CHANGED',
      { reference: 'FLT-1', newDepartureUtc: new Date('2026-12-01T10:00:00Z') },
    );
    expect(message.text).toContain('Hello Ali,');
    expect(message.text).toContain('reference: FLT-1');
    expect(message.text).toContain('newDepartureUtc: 2026-12-01T10:00:00.000Z');
  });
});
