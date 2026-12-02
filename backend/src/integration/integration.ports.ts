/**
 * What the Auth/Admin module needs from other members' modules.
 * Owners replace the defaults in integration.module.ts with real adapters.
 */
import { ProviderType } from '../users/user.enums';

/** Member 6 (GEN-12): supported currency codes from Countries.csv. */
export const CURRENCY_CATALOG = Symbol('CURRENCY_CATALOG');
export interface CurrencyCatalog {
  isSupported(code: string): Promise<boolean>;
}

/** Members 3 and 5: gate for ACC-12 deactivation. */
export const BOOKING_ACTIVITY = Symbol('BOOKING_ACTIVITY');
export interface BookingActivity {
  hasUpcomingConfirmedBookings(userId: string): Promise<boolean>;
  /**
   * ACC-12 (2026-11-20): a Pending Payment booking whose hold has not expired,
   * which could still be paid after the account is deactivated. Optional so
   * test doubles may leave it out; a missing method answers false.
   */
  hasLiveHolds?(userId: string): Promise<boolean>;
}

export type BookingType = 'flight' | 'hotel';
export const BOOKING_STATUSES = [
  'Pending Payment',
  'Confirmed',
  'Completed',
  'Expired',
  'Cancelled',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export interface AdminBookingsQuery {
  type?: BookingType;
  status?: BookingStatus;
  from?: Date;
  to?: Date;
  page: number;
  pageSize: number;
}

export interface AdminBookingRow {
  id: string;
  /** Null until the booking is Confirmed. */
  reference: string | null;
  type: BookingType;
  user: { id: string; name: string };
  provider: { id: string; name: string };
  dates: { start: Date; end?: Date };
  amount: { value: number; currency: string };
  status: BookingStatus;
}

/** Members 3 and 5: read-only data for ACC-17. */
export const ADMIN_BOOKINGS = Symbol('ADMIN_BOOKINGS');
export interface AdminBookingsSource {
  list(
    query: AdminBookingsQuery,
  ): Promise<{ rows: AdminBookingRow[]; total: number }>;
}

/** ACC-13, ACC-15: the admin's list of airlines or hotels, active or not. */
export const PROVIDER_CATALOG = Symbol('PROVIDER_CATALOG');
export interface ProviderListQuery {
  type: ProviderType;
  /** Part of the name, ignoring case. */
  search?: string;
  active?: boolean;
  page: number;
  pageSize: number;
}
export interface ProviderRow {
  type: ProviderType;
  id: string;
  name: string;
  isActive: boolean;
  /** The airline's code, or the hotel's "city, country". */
  detail: string;
}
export interface ProviderCatalog {
  list(
    query: ProviderListQuery,
  ): Promise<{ rows: ProviderRow[]; total: number }>;
}

/** Members 2 and 4: airline and hotel records for ACC-13 and ACC-15. */
export const PROVIDER_DIRECTORY = Symbol('PROVIDER_DIRECTORY');
export type ProviderActiveResult = 'changed' | 'unchanged' | 'not_found';
export interface ProviderDirectory {
  exists(type: ProviderType, id: string): Promise<boolean>;
  isActive(type: ProviderType, id: string): Promise<boolean>;
  setActive(
    type: ProviderType,
    id: string,
    active: boolean,
  ): Promise<ProviderActiveResult>;
}

/**
 * Member 1 (ACC-17): airline and hotel names for the admin booking list. Kept
 * apart from ProviderDirectory so modules that fake that port need no change.
 */
export const PROVIDER_NAMES = Symbol('PROVIDER_NAMES');
export interface ProviderNames {
  /** The provider's name, or null if it does not exist. */
  findName(type: ProviderType, id: string): Promise<string | null>;
}

export type AccountEvent = {
  type: 'ACCOUNT_SUSPENDED' | 'ACCOUNT_REACTIVATED';
  userId: string;
};
export type ProviderEvent = {
  type: 'PROVIDER_DEACTIVATED' | 'PROVIDER_REACTIVATED';
  providerType: ProviderType;
  providerId: string;
};

/**
 * Member 6 (GEN-01). For provider events the owner resolves the affected
 * parties, because they include users with bookings at that provider.
 */
export const NOTIFICATIONS = Symbol('NOTIFICATIONS');
export interface Notifications {
  publish(event: AccountEvent | ProviderEvent): Promise<void>;
}

/** Member 6 (GEN-07). */
export const AUDIT_LOG = Symbol('AUDIT_LOG');
export interface AuditEntry {
  actorId: string;
  action: string;
  targetType:
    'account' | ProviderType | 'post' | 'comment' | 'review' | 'itinerary';
  targetId: string;
}
export interface AuditLog {
  record(entry: AuditEntry): Promise<void>;
}
