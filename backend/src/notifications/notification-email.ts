import { MailMessage } from '../mail/mail.port';
import { NotificationType } from './schemas/notification.schema';

/** GEN-01-B: the email copy of each in-app notification. */
const COPY: Record<NotificationType, { subject: string; text: string }> = {
  BOOKING_CONFIRMED: {
    subject: 'Your booking is confirmed',
    text: 'Your payment was received and your booking is confirmed.',
  },
  BOOKING_CANCELLED: {
    subject: 'Your booking was cancelled',
    text: 'One of your bookings was cancelled.',
  },
  REFUND_UPDATED: {
    subject: 'Your refund was updated',
    text: 'The status of one of your refunds changed.',
  },
  FLIGHT_SCHEDULE_CHANGED: {
    subject: 'Your flight schedule changed',
    text: 'The airline changed the time of a flight you booked.',
  },
  BOOKING_CHANGED: {
    subject: 'Your booking was changed',
    text: 'Your flight booking was moved to the flight you chose.',
  },
  ACCOUNT_SUSPENDED: {
    subject: 'Your account was suspended',
    text: 'An administrator suspended your account. You cannot log in until it is reactivated.',
  },
  ACCOUNT_REACTIVATED: {
    subject: 'Your account was reactivated',
    text: 'An administrator reactivated your account. You can log in again.',
  },
  PROVIDER_DEACTIVATED: {
    subject: 'A provider was deactivated',
    text: 'A hotel or airline linked to your account was deactivated. Existing Confirmed bookings remain valid.',
  },
  PROVIDER_REACTIVATED: {
    subject: 'A provider was reactivated',
    text: 'A hotel or airline linked to your account was reactivated.',
  },
};

/** Simple values from the notification data, one "key: value" line each. */
function details(data: Record<string, unknown>): string[] {
  return Object.entries(data)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(
      ([key, value]) =>
        `${key}: ${
          value instanceof Date
            ? value.toISOString()
            : typeof value === 'object'
              ? JSON.stringify(value)
              : String(value)
        }`,
    );
}

export function notificationEmail(
  to: { email: string; name: string },
  type: NotificationType,
  data: Record<string, unknown>,
): MailMessage {
  const copy = COPY[type];
  const lines = details(data);
  return {
    to: to.email,
    subject: copy.subject,
    text: [
      `Hello ${to.name},`,
      '',
      copy.text,
      ...(lines.length > 0 ? ['', ...lines] : []),
      '',
      'You can also see this in your notifications in the app.',
    ].join('\n'),
  };
}
