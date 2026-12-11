import type { Metadata } from "next";
import { EmptyRow } from "@/components/admin/empty-row";
import { FilterBar, FilterField, inputClass, selectClass } from "@/components/admin/filter-bar";
import { Pager } from "@/components/admin/pager";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import { ROLE_LABELS, STATUS_LABELS, type AdminAccount } from "@/lib/admin/types";
import { formatDate } from "@/lib/format";
import { AccountActions } from "./account-actions";

export const metadata: Metadata = { title: "Accounts" };

type Search = { search?: string; role?: string; status?: string; page?: string };

/**
 * ACC-14 list with search and filters; ACC-07a, ACC-15, ACC-16 actions.
 * Dynamic SSR: the filters are in the URL and the server renders the page.
 */
export default async function AccountsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["search", "role", "status", "page"] as const) {
    if (params[key]) query.set(key, params[key]!);
  }
  const page = await serverFetch<Page<AdminAccount>>(`/api/admin/accounts?${query}`);

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Accounts</h1>
      <FilterBar resetHref="/admin/accounts">
        <FilterField label="Name or email" htmlFor="search">
          <input id="search" name="search" defaultValue={params.search} placeholder="Search" className={`${inputClass} w-56`} />
        </FilterField>
        <FilterField label="Role" htmlFor="role">
          <select id="role" name="role" defaultValue={params.role ?? ""} className={selectClass}>
            <option value="">All roles</option>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Status" htmlFor="status">
          <select id="status" name="status" defaultValue={params.status ?? ""} className={selectClass}>
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Registered</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.data.length === 0 ? (
              <EmptyRow colSpan={6}>No accounts match these filters.</EmptyRow>
            ) : (
              page.data.map((account) => (
                <TableRow key={account.id}>
                  <TableCell className="font-medium">{account.name}</TableCell>
                  <TableCell>{account.email}</TableCell>
                  <TableCell>{ROLE_LABELS[account.role]}</TableCell>
                  <TableCell>
                    <Badge variant={account.status === "ACTIVE" ? "secondary" : account.status === "SUSPENDED" ? "destructive" : "outline"}>
                      {STATUS_LABELS[account.status]}
                    </Badge>
                  </TableCell>
                  <TableCell>{formatDate(account.registrationDate)}</TableCell>
                  <TableCell className="text-right">
                    <AccountActions account={account} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <Pager page={page.page} totalPages={page.totalPages} total={page.total}
        params={{ search: params.search, role: params.role, status: params.status }} />
    </div>
  );
}
