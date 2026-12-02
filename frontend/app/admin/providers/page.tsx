import type { Metadata } from "next";
import Link from "next/link";
import { EmptyRow } from "@/components/admin/empty-row";
import { FilterBar, FilterField, inputClass, selectClass } from "@/components/admin/filter-bar";
import { Pager } from "@/components/admin/pager";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import type { AdminProvider, ProviderType } from "@/lib/admin/types";
import { cn } from "@/lib/utils";
import { ProviderActions } from "./provider-actions";

export const metadata: Metadata = { title: "Airlines & hotels" };

type Search = { type?: string; search?: string; status?: string; page?: string };

/** ACC-15: deactivate or reactivate a provider. Dynamic SSR. */
export default async function ProvidersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const type: ProviderType = params.type === "hotel" ? "hotel" : "airline";
  const query = new URLSearchParams({ type });
  for (const key of ["search", "status", "page"] as const) if (params[key]) query.set(key, params[key]!);
  const page = await serverFetch<Page<AdminProvider>>(`/api/admin/providers?${query}`);
  const noun = type === "hotel" ? "hotels" : "airlines";

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Airlines & hotels</h1>
      <div role="tablist" aria-label="Provider type" className="flex gap-1">
        {(["airline", "hotel"] as const).map((tab) => (
          <Link key={tab} role="tab" aria-selected={tab === type} href={`/admin/providers?type=${tab}`}
            className={cn("rounded-md px-3 py-1.5 text-sm", tab === type ? "bg-foreground text-background" : "hover:bg-muted")}>
            {tab === "airline" ? "Airlines" : "Hotels"}
          </Link>
        ))}
      </div>
      <FilterBar resetHref={`/admin/providers?type=${type}`}>
        <input type="hidden" name="type" value={type} />
        <FilterField label="Name" htmlFor="search">
          <input id="search" name="search" defaultValue={params.search} placeholder={`Search ${noun}`} className={`${inputClass} w-56`} />
        </FilterField>
        <FilterField label="Status" htmlFor="status">
          <select id="status" name="status" defaultValue={params.status ?? ""} className={selectClass}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="inactive">Deactivated</option>
          </select>
        </FilterField>
      </FilterBar>

      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>{type === "hotel" ? "City" : "Code"}</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.data.length === 0 ? (
              <EmptyRow colSpan={4}>No {noun} match these filters.</EmptyRow>
            ) : (
              page.data.map((provider) => (
                <TableRow key={provider.id}>
                  <TableCell className="font-medium">{provider.name}</TableCell>
                  <TableCell>{provider.detail}</TableCell>
                  <TableCell>
                    <Badge variant={provider.isActive ? "secondary" : "destructive"}>
                      {provider.isActive ? "Active" : "Deactivated"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <ProviderActions provider={provider} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <Pager page={page.page} totalPages={page.totalPages} total={page.total}
        params={{ type, search: params.search, status: params.status }} />
    </div>
  );
}
