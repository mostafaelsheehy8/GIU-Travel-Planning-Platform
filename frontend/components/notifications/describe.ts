import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import type { AppNotification } from "./types";

/** What the bell and the notifications page show for one notification. */
export interface NotificationView {
  title: string;
  body: string;
  /** Where "View" goes, when the notification is about a booking. */
  href?: string;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * The booking page for a notification: hotel reservations are Member 5's
 * /account/reservations/:id, flight bookings Member 3's /account/bookings/:id
 * (README route map). Ids are checked so a bad payload cannot build a link.
 * Always `bookingId`, never `changeId`: a FLT-27 change is not a booking of
 * its own, so /account/bookings/<changeId> would 404. The refunds module
 * sends the trip's booking id as `bookingId` and the change id separately.
 */
function bookingHref(data: Record<string, unknown>): string | undefined {
  const type = str(data.bookingType);
  const id = str(data.reservationId) ?? str(data.bookingId);
  if (!id || !/^[a-f\d]{24}$/i.test(id)) return undefined;
  if (type === "hotel") return `/account/reservations/${id}`;
  if (type === "flight") return `/account/bookings/${id}`;
  return undefined;
}

/** "Hotel reservation ABC123" / "Flight booking ABC123" / "Your booking". */
function bookingLabel(data: Record<string, unknown>): string {
  const ref = str(data.reference);
  const kind = data.bookingType === "hotel" ? "Hotel reservation" : data.bookingType === "flight" ? "Flight booking" : "Booking";
  return ref ? `${kind} ${ref}` : `Your ${kind.toLowerCase()}`;
}

function money(amount: unknown, currency: unknown): string | undefined {
  const value = num(amount);
  return value === undefined ? undefined : formatMoney(value, str(currency) ?? "EGP");
}

/**
 * GEN-01: a readable message for each type, from the data payload each
 * module sends (see the notify calls in backend/src). Missing fields are
 * left out instead of showing "undefined"; an unknown type gets a generic line.
 */
export function describeNotification(n: AppNotification): NotificationView {
  const d = n.data ?? {};
  const href = bookingHref(d);

  switch (n.type) {
    case "BOOKING_CONFIRMED": {
      if (d.bookingType === "hotel") {
        // Stay dates are calendar days, so read them in UTC (no shift by zone).
        const stay = str(d.checkIn) && str(d.checkOut)
          ? ` for ${formatDate(str(d.checkIn), { timeZone: "UTC" })} to ${formatDate(str(d.checkOut), { timeZone: "UTC" })}`
          : "";
        return {
          title: "Booking confirmed",
          body: `${bookingLabel(d)}${str(d.hotelName) ? ` at ${d.hotelName}` : ""}${stay} is confirmed.`,
          href,
        };
      }
      const total = money(d.totalAmount, d.currency);
      return {
        title: "Booking confirmed",
        body: `${bookingLabel(d)} is confirmed.${total ? ` Total paid: ${total}.` : ""}`,
        href,
      };
    }
    case "BOOKING_CANCELLED": {
      const refund = num(d.refundAmount);
      const refundText =
        refund && refund > 0
          ? ` A refund of ${money(refund, d.currency)}${num(d.refundPercent) !== undefined ? ` (${d.refundPercent}%)` : ""} will be refunded.`
          : " No refund is due.";
      const where = str(d.hotelName) ? ` at ${d.hotelName}` : "";
      return {
        title: "Booking cancelled",
        body: `${bookingLabel(d)}${where} was cancelled.${str(d.reason) ? ` Reason: ${d.reason}.` : ""}${refundText}`,
        href,
      };
    }
    case "REFUND_UPDATED": {
      const amount = money(d.amount, d.currency);
      const status = str(d.status);
      const line =
        status === "Refunded"
          ? `Your refund${amount ? ` of ${amount}` : ""} has been paid back to your original payment method.`
          : status === "Failed"
            ? `Your refund${amount ? ` of ${amount}` : ""} could not be completed. Please contact support.`
            : `Your refund${amount ? ` of ${amount}` : ""} is ${status ? status.toLowerCase() : "being processed"}.`;
      return { title: "Refund update", body: line, href };
    }
    case "FLIGHT_SCHEDULE_CHANGED": {
      const flight = str(d.flightNumber) ? `Flight ${d.flightNumber}` : "A flight you booked";
      // Airport-local times, as on the ticket.
      const dep = str(d.newDeparture) ? formatDateTime(str(d.newDeparture)!, { timeZone: str(d.departureTimeZone) }) : "";
      const arr = str(d.newArrival) ? formatDateTime(str(d.newArrival)!, { timeZone: str(d.arrivalTimeZone) }) : "";
      const times = dep && arr ? ` It now departs ${dep} and arrives ${arr} (local times).` : dep ? ` It now departs ${dep} (local time).` : "";
      return { title: "Flight schedule changed", body: `${flight} has a new schedule.${times}` };
    }
    case "BOOKING_CHANGED":
      return {
        title: "Booking changed",
        body: `${bookingLabel(d)} was moved to the flight you chose.`,
        href,
      };
    case "ACCOUNT_SUSPENDED":
      return { title: "Account suspended", body: "An administrator suspended your account." };
    case "ACCOUNT_REACTIVATED":
      return { title: "Account reactivated", body: "An administrator reactivated your account." };
    case "PROVIDER_DEACTIVATED":
    case "PROVIDER_REACTIVATED": {
      const kind = d.providerType === "hotel" ? "hotel" : d.providerType === "airline" ? "airline" : "provider";
      const name = kind.charAt(0).toUpperCase() + kind.slice(1);
      return n.type === "PROVIDER_DEACTIVATED"
        ? {
            title: `${name} deactivated`,
            body: `An administrator deactivated your ${kind}. Its listings are hidden; existing Confirmed bookings remain valid.`,
          }
        : {
            title: `${name} reactivated`,
            body: `An administrator reactivated your ${kind}. Its listings are visible again.`,
          };
    }
    default:
      return { title: "Notification", body: "You have a new update.", href };
  }
}
