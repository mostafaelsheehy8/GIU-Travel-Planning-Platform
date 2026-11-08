import { ApiProperty } from '@nestjs/swagger';
import {
  NOTIFICATION_TYPES,
  NotificationDocument,
  type NotificationType,
} from '../schemas/notification.schema';

export class NotificationDto {
  id!: string;

  @ApiProperty({ enum: NOTIFICATION_TYPES })
  type!: NotificationType;

  /** Event details, such as a booking reference or the old and new times. */
  @ApiProperty({ type: 'object', additionalProperties: true })
  data!: Record<string, unknown>;

  read!: boolean;

  @ApiProperty({ type: Date, nullable: true })
  readAt!: Date | null;

  createdAt!: Date;
}

export class NotificationsPageDto {
  data!: NotificationDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}

export class UnreadCountDto {
  count!: number;
}

export function toNotificationDto(
  notification: NotificationDocument,
): NotificationDto {
  return {
    id: notification.id,
    type: notification.type,
    data: notification.data ?? {},
    read: notification.readAt !== null,
    readAt: notification.readAt,
    createdAt: notification.createdAt,
  };
}
