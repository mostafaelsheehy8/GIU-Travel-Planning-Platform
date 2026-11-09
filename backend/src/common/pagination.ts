import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

/**
 * GEN-05: every list is paginated with a fixed page size of 10, and pages
 * start at 1. Response shape agreed in docs/api/API-CONTRACTS.md section 1.
 */
export const PAGE_SIZE = 10;

/** Extend this in a list endpoint's query DTO to accept `?page=`. */
export class PageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}

export interface Page<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** How many documents to skip for a page, for `.skip()` in a query. */
export function pageOffset(page: number): number {
  return (page - 1) * PAGE_SIZE;
}

/** Builds the shared page response from one page of rows and the total count. */
export function toPage<T>(data: T[], total: number, page: number): Page<T> {
  return {
    data,
    page,
    pageSize: PAGE_SIZE,
    total,
    totalPages: Math.ceil(total / PAGE_SIZE),
  };
}
