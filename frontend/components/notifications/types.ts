import type { Page } from "@/lib/api/types";

/** GEN-01: every notification type the backend sends (notification.schema.ts). */
export type NotificationType =
  | "BOOKING_CONFIRMED"
  | "BOOKING_CANCELLED"
  | "REFUND_UPDATED"
  | "FLIGHT_SCHEDULE_CHANGED"
  | "BOOKING_CHANGED"
  | "ACCOUNT_SUSPENDED"
  | "ACCOUNT_REACTIVATED"
  | "PROVIDER_DEACTIVATED"
  | "PROVIDER_REACTIVATED";

/** One row of `GET /api/notifications` (NotificationDto). */
export interface AppNotification {
  id: string;
  /** A string, so a type added later on the backend still shows. */
  type: NotificationType | (string & {});
  /** Depends on the type; read it with describeNotification(). */
  data: Record<string, unknown>;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

export type NotificationsPage = Page<AppNotification>;

/** `GET /api/notifications/unread-count`. */
export interface UnreadCount {
  count: number;
}
