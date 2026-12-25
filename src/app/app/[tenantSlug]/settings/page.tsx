import Link from "next/link";
import type { Metadata } from "next";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, memberships, registers, roles, taxClasses, tenants, users } from "@/db/schema";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice, Chip } from "@/components/ui";
import { BusinessSettingsForm, BranchRegisterForms, ModuleToggles } from "@/components/settings/SettingsForms";
import SettingsCentre, { AppearancePanel, type SettingsTab } from "@/components/settings/SettingsCentre";
import { MODULE_CODES, MODULES, PLANS, ROLE_TEMPLATES, type PlanCode, type RoleCode } from "@/lib/features";
import { formatMoney } from "@/lib/money";
import { stateName } from "@/lib/india";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

function D_rate(rate: string): string {
  return Number(rate).toFixed(2).replace(/\.?0+$/, "");
}

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tenantSlug } = await params;
  const sp = await searchParams;
  const initialTab = typeof sp.tab === "string" ? sp.tab : undefined;
  const actor = await requirePageActor(tenantSlug);
  const tenantId = actor.tenantId;

  const canSettings = can(actor, "settings.write");
  const canModules = can(actor, "settings.modules.write");
  const canStaff = can(actor, "settings.staff.manage");
  if (!(canSettings || canModules || canStaff)) {
    return (
      <div>
        <PageHeader eyebrow="Business" title="Settings" />
        <Notice tone="warn">Settings are limited to owners, managers and staff administrators. Personal appearance can still be toggled from the top bar.</Notice>
        <div className="card mt-5 p-6">
          <AppearancePanel />
        </div>
      </div>
    );
  }

  const tenantRows = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const tenant = tenantRows[0];
  if (!tenant) {
    return (
      <div>
        <PageHeader eyebrow="Business" title="Settings" />
        <Notice tone="warn">Business not found.</Notice>
      </div>
    );
  }

  const [branchRows, registerRows, moduleRes, taxRows, staffRes] = await Promise.all([
    db.select().from(branches).where(and(eq(branches.tenantId, tenantId), eq(branches.status, "active"))).orderBy(asc(branches.createdAt)),
    db.select({ id: registers.id, name: registers.name, code: registers.code, branchId: registers.branchId, isActive: registers.isActive }).from(registers).where(eq(registers.tenantId, tenantId)).orderBy(asc(registers.name)),
    db.execute(sql`select module_code, enabled from tenant_modules where tenant_id = ${tenantId}`),
    db.select({ id: taxClasses.id, name: taxClasses.name, kind: taxClasses.kind, rate: taxClasses.rate, isDefault: taxClasses.isDefault }).from(taxClasses).where(and(eq(taxClasses.tenantId, tenantId), eq(taxClasses.status, "active"))).orderBy(asc(taxClasses.name)),
    db.select({ id: memberships.id, name: users.name, email: users.email, roleName: roles.name, roleCode: roles.code, status: memberships.status }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).innerJoin(roles, eq(roles.id, memberships.roleId)).where(eq(memberships.tenantId, tenantId)).orderBy(asc(roles.name), asc(users.name)),
  ]);

  const enabled: Record<string, boolean> = {};
  for (const row of moduleRes.rows as { module_code: string; enabled: boolean }[]) enabled[row.module_code] = row.enabled;

  const plan = (tenant.planCode in PLANS ? tenant.planCode : "starter") as PlanCode;
  const planDef = PLANS[plan];
  const roleCodes = Object.keys(ROLE_TEMPLATES).filter((code) => staffRes.some((s) => s.roleCode === code));

  const tabs: SettingsTab[] = [
    {
      id: "general",
      label: "General & billing",
      description: "Business name, GSTIN, address, invoice series & pricing.",
      icon: "building",
      keywords: "business name legal gstin address phone email currency invoice series rounding discount tax inclusive",
      content: (
        <div>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-xl text-ink">General &amp; billing settings</h2>
              <p className="mt-1 max-w-2xl text-xs text-ink-faint">
                Changes apply to future documents only. Issued invoices keep their original snapshot for audit integrity.
              </p>
            </div>
            <Chip tone={tenant.gstin ? "green" : "amber"}>
              {tenant.gstin ? "GST registered" : "Unregistered · bills of supply"}
            </Chip>
          </div>
          {canSettings ? (
            <BusinessSettingsForm
              slug={tenantSlug}
              initial={{
                name: tenant.name,
                legalName: tenant.legalName ?? "",
                gstin: tenant.gstin ?? "",
                stateCode: tenant.stateCode,
                pricesIncludeTax: tenant.pricesIncludeTax,
                invoiceRounding: tenant.invoiceRounding,
                discountApprovalPercent: tenant.discountApprovalPercent,
                invoiceSeries: tenant.invoiceSeries,
                addressLine: tenant.addressLine ?? "",
                city: tenant.city ?? "",
                pincode: tenant.pincode ?? "",
                phone: tenant.phone ?? "",
                email: tenant.email ?? "",
              }}
            />
          ) : (
            <Notice tone="info">You can view settings, but editing the business profile requires <span className="mono">settings.write</span>.</Notice>
          )}
        </div>
      ),
    },
    {
      id: "appearance",
      label: "Appearance",
      description: "Theme, accent color & table density.",
      icon: "palette",
      keywords: "theme dark light system color accent density compact comfortable",
      content: <AppearancePanel />,
    },
    {
      id: "branches",
      label: "Branches & registers",
      description: "Locations and counter registers.",
      icon: "store",
      keywords: "branch register counter location state",
      content: (
        <div>
          <h2 className="font-display text-xl text-ink">Branches &amp; registers</h2>
          <p className="mt-1 text-xs text-ink-faint">
            {branchRows.length} of {planDef.limits.branches} branches used on {planDef.name} · {registerRows.length} register{registerRows.length === 1 ? "" : "s"}.
          </p>
          <div className="mt-4 space-y-3">
            {branchRows.map((b) => (
              <div key={b.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink">{b.name} <span className="chip chip-grey ml-1">{b.code}</span></p>
                    <p className="mt-0.5 text-[0.74rem] text-ink-faint">{b.stateCode} · {stateName(b.stateCode)} · {b.timezone}{b.isDefault ? " · default" : ""}</p>
                  </div>
                  {b.id === actor.branchId ? <Chip tone="lime">Active branch</Chip> : null}
                </div>
                <ul className="mt-2.5 space-y-1.5">
                  {registerRows.filter((r) => r.branchId === b.id).map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 text-[0.8rem]">
                      <span className="text-ink-soft">{r.name} <span className="mono text-[0.7rem] text-ink-faint">({r.code})</span></span>
                      {r.isActive ? <Chip tone="green">Active</Chip> : <Chip tone="grey">Inactive</Chip>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {canSettings ? (
            <div className="mt-5 border-t border-[var(--border)] pt-4">
              <BranchRegisterForms slug={tenantSlug} branches={branchRows.map((b) => ({ id: b.id, name: b.name, stateCode: b.stateCode, code: b.code }))} />
            </div>
          ) : null}
        </div>
      ),
    },
    {
      id: "modules",
      label: "Modules",
      description: "Enable or disable business features.",
      icon: "sliders",
      keywords: "modules features pos inventory purchases accounting reports dependencies plan",
      content: (
        <div>
          <h2 className="font-display text-xl text-ink">Module configuration</h2>
          <p className="mt-1 mb-4 text-xs text-ink-faint">
            Turning off a module hides its navigation and blocks new entries while keeping all historical records safe and readable.
          </p>
          <ModuleToggles
            slug={tenantSlug}
            enabled={Object.fromEntries(MODULE_CODES.map((code) => [code, enabled[code] ?? MODULES[code].core ?? false]))}
            canManage={canModules}
          />
          <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-xs leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">Plan: {planDef.name}</p>
            <p className="mt-1">{planDef.limits.branches} branches · {planDef.limits.registersPerBranch} registers per branch · {planDef.limits.staff} staff logins.</p>
            <p className="mt-1 text-ink-faint">
              Planning price: {planDef.priceMonthly === 0 ? "Free during pilot" : `${formatMoney(String(planDef.priceMonthly), planDef.currency)} / month`}.
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "staff",
      label: "Staff & access",
      description: "Roles, members and permissions.",
      icon: "users",
      keywords: "staff users roles permissions access cashier manager owner accountant",
      content: (
        <div>
          <h2 className="font-display text-xl text-ink">Staff &amp; roles</h2>
          <p className="mt-1 text-xs text-ink-faint">
            Permissions are enforced server-side on every API route and page load.
          </p>
          <div className="mt-4 table-wrap rounded-xl border border-[var(--border)] overflow-hidden">
            <table className="table">
              <thead><tr><th>Member</th><th>Role</th><th>Status</th></tr></thead>
              <tbody>
                {staffRes.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <span className="font-medium text-ink">{s.name}</span>
                      <span className="block text-[0.7rem] text-ink-faint">{s.email}</span>
                    </td>
                    <td className="text-[0.8rem] text-ink-soft">{s.roleName}{s.email === actor.userEmail ? " (you)" : ""}</td>
                    <td>{s.status === "active" ? <Chip tone="green">Active</Chip> : <Chip tone="grey">Disabled</Chip>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-5 space-y-2.5">
            <p className="label">Role capabilities</p>
            {roleCodes.map((code) => {
              const tpl = ROLE_TEMPLATES[code as RoleCode];
              return (
                <div key={code} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs">
                  <p className="font-semibold text-ink">{tpl.name} <span className="font-normal text-ink-faint">— {tpl.blurb}</span></p>
                  <p className="mt-1 text-ink-faint">{tpl.permissions.length} permissions enabled.</p>
                </div>
              );
            })}
          </div>
          <Notice tone="info" className="mt-4">
            Email staff invitations and custom per-role overrides are not enabled in this release. Contact platform support to add or disable staff logins.
          </Notice>
        </div>
      ),
    },
    {
      id: "data",
      label: "Data, taxes & system",
      description: "Tax classes, exports and platform limits.",
      icon: "database",
      keywords: "tax gst export csv system limits offline",
      content: (
        <div className="space-y-5">
          <div>
            <h2 className="font-display text-xl text-ink">Tax classes</h2>
            <p className="mt-1 text-xs text-ink-faint">GST rates snapshotted onto each invoice line when issued.</p>
            <div className="mt-3 table-wrap rounded-xl border border-[var(--border)] overflow-hidden">
              <table className="table">
                <thead><tr><th>Class</th><th>Treatment</th><th className="text-right">Rate</th><th /></tr></thead>
                <tbody>
                  {taxRows.map((t) => (
                    <tr key={t.id}>
                      <td className="font-medium text-ink">{t.name}</td>
                      <td className="text-xs text-ink-soft">{t.kind === "gst" ? "GST taxable" : t.kind === "exempt" ? "Exempt" : t.kind === "nil" ? "Nil rated" : "Non-GST"}</td>
                      <td className="num text-right">{D_rate(t.rate)}%</td>
                      <td>{t.isDefault ? <Chip tone="lime">Default</Chip> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="border-t border-[var(--border)] pt-4">
            <h3 className="font-display text-lg text-ink">Exports &amp; limitations</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {can(actor, "tenant.export") ? (
                <a href={`/api/v1/exports/invoices?tenant=${tenantSlug}`} className="btn btn-outline btn-sm">
                  Download Invoices CSV
                </a>
              ) : null}
              <Link href="/help" className="btn btn-ghost btn-sm">
                View Help &amp; System Limits
              </Link>
            </div>
            <p className="hint mt-3">
              Not included in this release: e-invoicing (IRN), e-way bills, offline billing, payment gateway auto-verification, and batch/serial stock tracking.
            </p>
          </div>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        eyebrow={`Business · ${tenant.slug}`}
        title="Settings"
        description="Manage your business profile, appearance, branches, modules, staff permissions and exports from one place."
      />
      {!tenant.onboardingComplete ? (
        <Notice tone="warn" className="mb-5">Onboarding is not marked complete. Finish setup before live billing.</Notice>
      ) : null}
      <SettingsCentre tabs={tabs} initialTab={initialTab} />
    </div>
  );
}
