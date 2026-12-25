import Link from "next/link";
import { Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import TenantStatusControl from "@/components/platform/TenantStatusControl";
import { formatDateTime } from "@/lib/dates";
import { templateFor } from "@/lib/features";

export type PlatformTenantRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  plan_code: string;
  template: string;
  created_at: string;
  suspended_reason: string | null;
  branches: number;
  members: number;
  invoices: number;
  last_activity: string | null;
};

export default function TenantTable({
  tenants,
  basePath,
  filters,
  pagination,
}: {
  tenants: PlatformTenantRow[];
  basePath: string;
  filters: { q: string; status: string; plan: string; template: string };
  pagination: { page: number; pages: number; total: number };
}) {
  function pageHref(p: number) {
    const usp = new URLSearchParams();
    if (filters.q) usp.set("q", filters.q);
    if (filters.status !== "all") usp.set("status", filters.status);
    if (filters.plan !== "all") usp.set("plan", filters.plan);
    if (filters.template !== "all") usp.set("template", filters.template);
    usp.set("page", String(p));
    return `${basePath}?${usp.toString()}`;
  }

  return (
    <section className="card overflow-hidden">
      <form
        method="get"
        action={basePath}
        className="flex flex-wrap items-end gap-2.5 border-b border-[var(--border)] bg-[var(--surface-2)] px-5 py-4"
      >
        <div className="min-w-[200px] flex-1">
          <label className="label" htmlFor="pt-q">Search business</label>
          <input
            id="pt-q"
            name="q"
            defaultValue={filters.q}
            className="field field-sm"
            placeholder="Name or slug…"
          />
        </div>
        <div>
          <label className="label" htmlFor="pt-status">Status</label>
          <select id="pt-status" name="status" defaultValue={filters.status} className="field field-sm w-auto min-w-[120px]">
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pt-plan">Plan</label>
          <select id="pt-plan" name="plan" defaultValue={filters.plan} className="field field-sm w-auto min-w-[120px]">
            <option value="all">All plans</option>
            <option value="starter">Starter pilot</option>
            <option value="growth">Growth</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pt-tpl">Template</label>
          <select id="pt-tpl" name="template" defaultValue={filters.template} className="field field-sm w-auto min-w-[140px]">
            <option value="all">All types</option>
            <option value="retail">Retail &amp; supermarket</option>
            <option value="food_service">Food service</option>
            <option value="services">Services &amp; freelancers</option>
            <option value="wholesale">Wholesale</option>
          </select>
        </div>
        <div className="flex gap-1.5">
          <button type="submit" className="btn btn-primary btn-sm">Filter</button>
          {filters.q || filters.status !== "all" || filters.plan !== "all" || filters.template !== "all" ? (
            <Link href={basePath} className="btn btn-ghost btn-sm">Clear</Link>
          ) : null}
        </div>
      </form>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Business</th>
              <th>Plan / template</th>
              <th>Status</th>
              <th className="text-right">Branches</th>
              <th className="text-right">Staff</th>
              <th className="text-right">Invoices</th>
              <th>Last activity</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {tenants.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-sm text-ink-faint">
                  No businesses match these filters.
                </td>
              </tr>
            ) : (
              tenants.map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link
                      href={`/platform/tenants/${t.id}/settings`}
                      className="font-semibold text-ink hover:text-[var(--primary)] hover:underline"
                    >
                      {t.name}
                    </Link>
                    <span className="mt-0.5 block text-[0.7rem] text-ink-faint">/{t.slug}</span>
                    {t.status === "suspended" && t.suspended_reason ? (
                      <span className="mt-1 block text-[0.7rem] text-[var(--color-amber)]">
                        Reason: {t.suspended_reason}
                      </span>
                    ) : null}
                  </td>
                  <td className="text-[0.78rem] text-ink-soft">
                    {t.plan_code === "growth" ? "Growth" : "Starter pilot"}
                    <span className="mt-0.5 block text-[0.7rem] text-ink-faint">{templateFor(t.template).name}</span>
                  </td>
                  <td>
                    {t.status === "active" ? <Chip tone="green">Active</Chip> : <Chip tone="red">Suspended</Chip>}
                  </td>
                  <td className="num text-right">{t.branches}</td>
                  <td className="num text-right">{t.members}</td>
                  <td className="num text-right">{t.invoices}</td>
                  <td className="whitespace-nowrap text-[0.74rem] text-ink-soft">
                    {t.last_activity ? formatDateTime(t.last_activity) : "—"}
                  </td>
                  <td className="align-top text-right">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Link
                        href={`/platform/tenants/${t.id}/settings`}
                        className="btn btn-primary btn-sm"
                      >
                        <Icon name="settings" className="h-3.5 w-3.5" />
                        Manage settings
                      </Link>
                      <TenantStatusControl tenantId={t.id} tenantName={t.name} status={t.status} />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--surface-2)] px-5 py-3 text-xs text-ink-faint">
        <span>
          {pagination.total} business{pagination.total === 1 ? "" : "es"} · page {pagination.page} of {pagination.pages}
        </span>
        <div className="flex gap-2">
          {pagination.page > 1 ? (
            <Link href={pageHref(pagination.page - 1)} className="btn btn-outline btn-sm">Previous</Link>
          ) : null}
          {pagination.page < pagination.pages ? (
            <Link href={pageHref(pagination.page + 1)} className="btn btn-outline btn-sm">Next</Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}
