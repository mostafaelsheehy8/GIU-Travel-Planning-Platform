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
  /** The query key for this list's page. Default "page". */
  pageKey?: string;
}) {
  const { pageKey, ...rest } = page;
  return <Pagination page={rest} params={params} pageKey={pageKey} />;
}
