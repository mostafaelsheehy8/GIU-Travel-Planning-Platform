import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { assertOwnerOrThrow } from '../auth/ownership';
import { MAILER, Mailer } from '../mail/mail.port';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import {
  AccountEvent,
  Notifications,
  ProviderEvent,
} from '../integration/integration.ports';
import {
  FLIGHT_PAYMENT_TARGET,
  HOTEL_PAYMENT_TARGET,
  NotificationType as BookingNotificationType,
  Notifier,
  PaymentTarget,
} from '../integration/payment.ports';
import { ProviderType, Role } from '../users/user.enums';
import { UsersService } from '../users/users.service';
import { NotificationDto, toNotificationDto } from './dto/notification.dto';
import { notificationEmail } from './notification-email';
import {
  Notification,
  NotificationDocument,
  NotificationType,
} from './schemas/notification.schema';

interface Reader {
  id: string;
  role: Role;
}

/**
 * GEN-01 in-app notifications. One store for every event, so each user has a
 * single list and a single unread count. Implements both ports:
 * - Notifications.publish (Member 1): account and provider events.
 * - Notifier.notify (Members 2, 3, 5): booking, refund and schedule events.
 */
@Injectable()
export class NotificationsService implements Notifications, Notifier {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectModel(Notification.name)
    private readonly notifications: Model<Notification>,
    private readonly users: UsersService,
    @Optional()
    @Inject(FLIGHT_PAYMENT_TARGET)
    private readonly flightBookings?: PaymentTarget,
    @Optional()
    @Inject(HOTEL_PAYMENT_TARGET)
    private readonly hotelReservations?: PaymentTarget,
    @Optional() @Inject(MAILER) private readonly mailer?: Mailer,
  ) {}

  async notify(
    userIds: string[],
    type: BookingNotificationType,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.create(userIds, type, payload);
  }

  /**
   * Account events go to that account. Provider events (ACC-15) go to the
   * provider's moderators, including suspended ones so they see it once
   * reactivated, and to users with upcoming Confirmed bookings there.
   */
  async publish(event: AccountEvent | ProviderEvent): Promise<void> {
    if ('userId' in event) {
      await this.create([event.userId], event.type, {});
      return;
    }
    const { providerType, providerId } = event;
    const [moderators, customers] = await Promise.all([
      this.users.findModeratorIdsForProvider(providerType, providerId),
      this.customersOf(providerType, providerId),
    ]);
    await this.create([...moderators, ...customers], event.type, {
      providerType,
      providerId,
    });
  }

  /** The reader's notifications, newest first (GEN-05 page size). */
  async list(userId: string, page: number): Promise<Page<NotificationDto>> {
    const filter = { userId };
    const [rows, total] = await Promise.all([
      this.notifications
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE),
      this.notifications.countDocuments(filter),
    ]);
    return toPage(rows.map(toNotificationDto), total, page);
  }

  unreadCount(userId: string): Promise<number> {
    return this.notifications.countDocuments({ userId, readAt: null });
  }

  /** Marks one of the reader's notifications read; reading again keeps the first time. */
  async markRead(reader: Reader, id: string): Promise<NotificationDto> {
    const notification = await this.findOwned(reader, id);
    if (notification.readAt === null) {
      const updated = await this.notifications.findOneAndUpdate(
        { _id: id, readAt: null },
        { readAt: new Date() },
        { new: true },
      );
      // Null means another request marked it read first.
      return toNotificationDto(updated ?? (await this.findOwned(reader, id)));
    }
    return toNotificationDto(notification);
  }

  private async findOwned(
    reader: Reader,
    id: string,
  ): Promise<NotificationDocument> {
    const notification = await this.notifications.findById(id);
    if (!notification) throw new NotFoundException('Notification not found');
    // Notifications are private, so admins cannot read other users' either.
    assertOwnerOrThrow(reader, notification.userId);
    return notification;
  }

  private async create(
    userIds: string[],
    type: NotificationType,
    data: Record<string, unknown>,
  ): Promise<void> {
    const recipients = [...new Set(userIds)];
    if (recipients.length === 0) return;
    await this.notifications.insertMany(
      recipients.map((userId) => ({ userId, type, data })),
    );
    // GEN-01-B: an email copy, sent after the action so a slow or failing
    // mail server never fails or delays the booking, refund or admin action.
    void this.email(recipients, type, data).catch((error: unknown) =>
      this.logger.error(`Email for ${type} failed`, error),
    );
  }

  private async email(
    userIds: string[],
    type: NotificationType,
    data: Record<string, unknown>,
  ): Promise<void> {
    const mailer = this.mailer;
    if (!mailer) return;
    const recipients = await this.users.findEmailRecipients(userIds);
    const results = await Promise.allSettled(
      recipients.map((to) => mailer.send(notificationEmail(to, type, data))),
    );
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed > 0) {
      this.logger.error(`${failed} of ${results.length} ${type} emails failed`);
    }
  }

  private async customersOf(
    type: ProviderType,
    providerId: string,
  ): Promise<string[]> {
    const target =
      type === ProviderType.AIRLINE
        ? this.flightBookings
        : this.hotelReservations;
    if (!target) {
      this.logger.warn(
        `No ${type} booking module is connected; only moderators are notified`,
      );
      return [];
    }
    return target.findUserIdsWithUpcomingConfirmedBookings(providerId);
  }
}
