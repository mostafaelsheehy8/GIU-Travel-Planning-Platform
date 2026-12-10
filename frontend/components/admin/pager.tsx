import { Pagination } from "@/components/shared/pagination";

/**
 * The shared Pagination (GEN-05) with the props the admin and blog pages
 * already pass. New pages use Pagination directly.
 */
export function Pager({
  params,
  ...page
}: {
  page: number;
  totalPages: number;
  total: number;
  /** The current query string values, page excluded. */
  params: Record<string, string | undefined>;
}) {
  return <Pagination page={page} params={params} />;
}
