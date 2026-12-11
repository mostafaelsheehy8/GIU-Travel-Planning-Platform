/** Shapes shared by every module, matching the backend (API-CONTRACTS.md). */

export enum Role {
  USER = "USER",
  ADMIN = "ADMIN",
  HOTEL_MODERATOR = "HOTEL_MODERATOR",
  AIRLINE_MODERATOR = "AIRLINE_MODERATOR",
}

export type AccountStatus = "ACTIVE" | "SUSPENDED" | "DEACTIVATED";

/** `GET /api/auth/me` (ACC-19). */
export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: AccountStatus;
  mustChangePassword: boolean;
  emailVerified: boolean;
  phone?: string;
  preferredCurrency?: string;
  assignedProvider?: { type: "hotel" | "airline"; id: string };
  createdAt: string;
}

/** One field's messages in a 400 (GEN-02). */
export interface FieldErrorDetail {
  field: string;
  messages: string[];
}

/** Every error the API returns. */
export interface ErrorBody {
  statusCode: number;
  message: string;
  error: string;
  details?: FieldErrorDetail[];
}

/** Every paged list (GEN-05): 10 per page, pages start at 1. */
export interface Page<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
