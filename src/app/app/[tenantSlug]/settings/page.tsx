import Link from "next/link";
import type { Metadata } from "next";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, memberships, registers, roles, taxClasses, tenants, users } from "@/db/schema";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice, Chip } from "@/components/ui";
import { BusinessSettingsForm, BranchRegisterForms, ModuleToggles } from "@/components/settings/SettingsForms";
import AppearanceSettings from "@/components/settings/AppearanceSettings";
import SettingsHub, { type SettingsTab } from "@/components/settings/SettingsHub";
import { MODULE_CODES, MODULES, PLANS, ROLE_TEMPLATES, type PlanCode, type RoleCode } from "@/lib/features";
import { formatMoney } from "@/lib/money";
import { stateName } from "@/lib/india";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

function formatRate(rate: string): string {
  return Number(rate).toFixed(2).replace(/\.?0+$/, "");
}

export default async function SettingsPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const tenantId = actor.tenantId;

  const canSettings = can(actor, "settings.write");
  const canModules = can(actor, "settings.modules.write");
  const canStaff = can(actor, "settings.staff.manage");
  if (!(canSettings || canModules || canStaff)) {
    return (
      <div>
        <PageHeader eyebrow="Business" title="Settings" />
        <SettingsHub
          tabs={[
            {
              id: "appearance",
              label: "Appearance",
              icon: "sparkles",
              keywords: "theme dark light system accent color density",
              content: <AppearanceSettings />,
            },
          ]}
        />
        <Notice tone="warn" className="mt-5">
          Business settings are limited to owners, managers and staff administrators. Personal appearance preferences above are always available.
        </Notice>
      </div>
    );
  }

  const tenantRows = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const tenant = tenantRows[0];
  if (!tenant) {
    return (
      <div>
        <PageHeader eyebrow="Business" title="Settings" />
        <Notice tone="warn">Tenant not found.</Notice>
      </div>
    );
  }
  const branchRows = await db
    .select()
    .from(branches)
    .where(and(eq(branches.tenantId, tenantId), eq(branches.status, "active")))
    .orderBy(asc(branches.createdAt));
  const registerRows = await db
    .select({ id: registers.id, name: registers.name, code: registers.code, branchId: registers.branchId, isActive: registers.isActive })
    .from(registers)
    .where(eq(registers.tenantId, tenantId))
    .orderBy(asc(registers.name));
  const moduleRes = await db.execute(sql`select module_code, enabled from tenant_modules where tenant_id = ${tenantId}`);
  const enabled: Record<string, boolean> = {};
  for (const row of moduleRes.rows as { module_code: string; enabled: boolean }[]) enabled[row.module_code] = row.enabled;
  const taxRows = await db
    .select({ id: taxClasses.id, name: taxClasses.name, kind: taxClasses.kind, rate: taxClasses.rate, isDefault: taxClasses.isDefault })
    .from(taxClasses)
    .where(and(eq(taxClasses.tenantId, tenantId), eq(taxClasses.status, "active")))
    .orderBy(asc(taxClasses.name));
  const staffRes = await db
    .select({ id: memberships.id, name: users.name, email: users.email, roleName: roles.name, roleCode: roles.code, status: memberships.status, joinedAt: memberships.createdAt })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(eq(memberships.tenantId, tenantId))
    .orderBy(asc(roles.name), asc(users.name));

  const plan = (tenant.planCode in PLANS ? tenant.planCode : "starter") as PlanCode;
  const planDef = PLANS[plan];
  const roleCodes = Object.keys(ROLE_TEMPLATES).filter((code) => staffRes.some((s) => s.roleCode === code));

  const tabs: SettingsTab[] = [
    {
      id: "general",
      label: "Business & billing",
      icon: "building",
      keywords: "general name legal gstin address phone email state series rounding discount tax inclusive",
      content: (
        <div>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-xl text-ink">Business profile &amp; billing rules</h2>
              <p className="mt-1 max-w-2xl text-[0.8rem] leading-relaxed text-ink-faint">
                Legal identity, place of business, GSTIN and pricing policy. Changes apply only to future documents;
                issued invoices keep their original snapshot.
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
            <Notice tone="info">You can view this section, but editing requires the settings.write permission.</Notice>
          )}
        </div>
      ),
    },
    {
      id: "appearance",
      label: "Appearance",
      icon: "sparkles",
      keywords: "theme dark light system accent color density brand personalization",
      content: <AppearanceSettings />,
    },
    {
      id: "branches",
      label: "Branches & counters",
      icon: "store",
      keywords: "branch register counter location state pos shift",
      content: (
        <div>
          <h2 className="font-display text-xl text-ink">Branches &amp; registers</h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-faint">
            {branchRows.length} of {planDef.limits.branches} branches used on the {planDef.name} plan · {registerRows.length} register{registerRows.length === 1 ? "" : "s"} total.
          </p>
          <div className="mt-4 space-y-3">
            {branchRows.map((b) => (
              <div key={b.id} className="rounded-xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      {b.name} <span className="chip chip-grey ml-1">{b.code}</span>
                    </p>
                    <p className="mt-0.5 text-[0.74rem] text-ink-faint">
                      {b.stateCode} · {stateName(b.stateCode)} · {b.timezone}{b.isDefault ? " · default" : ""}
                    </p>
                  </div>
                  {b.id === actor.branchId ? <Chip tone="lime">Active branch</Chip> : null}
                </div>
                <ul className="mt-2.5 space-y-1.5">
                  {registerRows
                    .filter((r) => r.branchId === b.id)
                    .map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-3 text-[0.8rem]">
                        <span className="text-ink-soft">
                          {r.name} <span className="mono text-[0.7rem] text-ink-faint">({r.code})</span>
                        </span>
                        {r.isActive ? <Chip tone="green">Active</Chip> : <Chip tone="grey">Inactive</Chip>}
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
          {canSettings ? (
            <div className="mt-5 border-t border-[var(--ub-line)] pt-4">
              <BranchRegisterForms
                slug={tenantSlug}
                branches={branchRows.map((b) => ({ id: b.id, name: b.name, stateCode: b.stateCode, code: b.code }))}
              />
            </div>
          ) : null}
        </div>
      ),
    },
    {
      id: "modules",
      label: "Modules & plan",
      icon: "layers",
      keywords: "modules features enable disable pos inventory purchases finance reports plan limit",
      content: (
        <div>
          <h2 className="font-display text-xl text-ink">Modules &amp; entitlements</h2>
          <p className="mt-1 mb-4 text-[0.8rem] leading-relaxed text-ink-faint">
            Turn optional features on or off without losing historical records. Core modules remain enabled and dependent
            modules must be turned off first.
          </p>
          <ModuleToggles
            slug={tenantSlug}
            enabled={Object.fromEntries(MODULE_CODES.map((code) => [code, enabled[code] ?? MODULES[code].core ?? false]))}
            canManage={canModules}
          />
          <div className="mt-4 rounded-xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-4 text-[0.8rem] leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">Plan: {planDef.name}</p>
            <p className="mt-1">{planDef.blurb}</p>
            <p className="mt-1.5 text-[0.74rem] text-ink-faint">
              Limits: {planDef.limits.branches} branches · {planDef.limits.registersPerBranch} registers/branch · {planDef.limits.staff} staff logins
              {planDef.priceMonthly === 0 ? " · free during pilot" : ` · ${formatMoney(String(planDef.priceMonthly), planDef.currency)}/mo when billing goes live`}.
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "staff",
      label: "Staff & access",
      icon: "users",
      keywords: "staff users roles permissions access owner manager cashier accountant auditor",
      content: (
        <div>
          <h2 className="font-display text-xl text-ink">Staff &amp; roles</h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-faint">
            Permissions are enforced on the server for every page, action and export.
          </p>
          <div className="mt-4 table-wrap">
            <table className="table">
              <thead><tr><th>Member</th><th>Role</th><th>Status</th></tr></thead>
              <tbody>
                {staffRes.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <span className="font-medium text-ink">{s.name}</span>
                      <span className="mt-0.5 block text-[0.7rem] text-ink-faint">{s.email}</span>
                    </td>
                    <td className="text-[0.8rem] text-ink-soft">
                      {s.roleName}{s.email === actor.userEmail ? " (you)" : ""}
                    </td>
                    <td>{s.status === "active" ? <Chip tone="green">Active</Chip> : <Chip tone="grey">Disabled</Chip>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-5 border-t border-[var(--ub-line)] pt-4">
            <h3 className="label">Role permission sets in use</h3>
            <ul className="mt-2 space-y-2.5">
              {roleCodes.map((code) => {
                const tpl = ROLE_TEMPLATES[code as RoleCode];
                return (
                  <li key={code} className="rounded-xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-3 text-[0.8rem]">
                    <p className="font-semibold text-ink">
                      {tpl.name} <span className="font-normal text-ink-faint">— {tpl.blurb}</span>
                    </p>
                    <p className="mt-1 text-[0.72rem] text-ink-faint">{tpl.permissions.length} permissions enabled</p>
                  </li>
                );
              })}
            </ul>
            <p className="hint mt-3">
              Staff email invitations and custom per-user permission overrides are not enabled in this release.
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "tax",
      label: "Tax & system",
      icon: "shield",
      keywords: "tax gst classes hsn export data system limits audit",
      content: (
        <div className="space-y-6">
          <div>
            <h2 className="font-display text-xl text-ink">GST tax classes</h2>
            <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-faint">
              Rates are stored on each class and snapshotted onto every issued invoice line.
            </p>
            <div className="mt-3 table-wrap">
              <table className="table">
                <thead><tr><th>Class</th><th>Treatment</th><th className="text-right">Rate</th><th /></tr></thead>
                <tbody>
                  {taxRows.map((t) => (
                    <tr key={t.id}>
                      <td className="font-medium text-ink">{t.name}</td>
                      <td className="text-[0.8rem] text-ink-soft">
                        {t.kind === "gst" ? "GST taxable" : t.kind === "exempt" ? "Exempt" : t.kind === "nil" ? "Nil rated" : "Non-GST supply"}
                      </td>
                      <td className="num text-right">{formatRate(t.rate)}%</td>
                      <td>{t.isDefault ? <Chip tone="lime">Default</Chip> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="border-t border-[var(--ub-line)] pt-5">
            <h3 className="font-display text-lg text-ink">Data &amp; system status</h3>
            <p className="mt-1 text-[0.8rem] text-ink-faint">
              Export invoices for your accountant or review the full list of implemented vs deferred capabilities.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {can(actor, "tenant.export") ? (
                <a href={`/api/v1/exports/invoices?tenant=${encodeURIComponent(tenantSlug)}`} className="btn btn-outline btn-sm">
                  Export invoices (CSV)
                </a>
              ) : null}
              <Link href="/help" className="btn btn-ghost btn-sm">Help &amp; known limits</Link>
            </div>
            <Notice tone="info" className="mt-4">
              Offline billing, e-invoicing (IRN), e-way bills, payment gateway auto-settlement, batches/serials and
              staff email invites are deliberately not active in this release.
            </Notice>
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
        description="Configure your business profile, appearance, branches, modules, staff roles and tax defaults in one place."
      />

      {!tenant.onboardingComplete ? (
        <Notice tone="warn" className="mb-5">
          Onboarding is not marked complete for this workspace. Review your settings before live billing.
        </Notice>
      ) : null}

      <SettingsHub tabs={tabs} />
    </div>
  );
}
