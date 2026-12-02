import type { AccountStatus, Role } from "@/lib/api/types";

/** `GET /api/admin/accounts` rows (ACC-14). */
export interface AdminAccount {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: AccountStatus;
  registrationDate: string;
}

export type ProviderType = "airline" | "hotel";

/** `GET /api/admin/providers` rows (ACC-13, ACC-15). */
export interface AdminProvider {
  type: ProviderType;
  id: string;
  name: string;
  isActive: boolean;
  /** The airline's code, or the hotel's "city, country". */
  detail: string;
}

export type BookingStatus = "Pending Payment" | "Confirmed" | "Cancelled" | "Completed" | "Expired";

/** `GET /api/admin/bookings` rows (ACC-17). */
export interface AdminBookingRow {
  id: string;
  reference: string | null;
  type: "flight" | "hotel";
  user: { id: string; name: string };
  provider: { id: string; name: string };
  dates: { start: string; end?: string };
  amount: { value: number; currency: string };
  status: BookingStatus;
}

interface Counts {
  bookings: number;
  confirmed: number;
  completed: number;
  cancelled: number;
  revenue: number;
}

/** `GET /api/admin/analytics/providers` (BON-01). */
export interface ProviderAnalytics {
  from: string;
  to: string;
  totals: Counts & { currency: string };
  providers: {
    data: (Counts & { provider: { type: "flight" | "hotel"; id: string; name: string } })[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export const BOOKING_STATUSES: BookingStatus[] = [
  "Pending Payment",
  "Confirmed",
  "Cancelled",
  "Completed",
  "Expired",
];

export const ROLE_LABELS: Record<Role, string> = {
  USER: "Registered user",
  ADMIN: "Admin",
  HOTEL_MODERATOR: "Hotel moderator",
  AIRLINE_MODERATOR: "Airline moderator",
};

export const STATUS_LABELS: Record<AccountStatus, string> = {
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  DEACTIVATED: "Deactivated",
};
