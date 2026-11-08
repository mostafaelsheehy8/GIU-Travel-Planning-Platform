import { PAGE_SIZE } from './blog.constants';

/** The list response shape agreed by the team (API-CONTRACTS.md, section 1). */
export interface Page<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Number of rows to skip for a 1-based page number. */
export function pageOffset(page: number, pageSize = PAGE_SIZE): number {
  return (page - 1) * pageSize;
}

export function toPage<T>(
  data: T[],
  page: number,
  total: number,
  pageSize = PAGE_SIZE,
): Page<T> {
  return {
    data,
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  };
}
