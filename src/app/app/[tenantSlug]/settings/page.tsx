import type { Metadata } from "next";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, memberships, registers, roles, taxClasses, tenants, users } from "@/db/schema";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice, Chip } from "@/components/ui";
import { BusinessSettingsForm, BranchRegisterForms, ModuleToggles } from "@/components/settings/SettingsForms";
import { MODULE_CODES, MODULES, PLANS, PLAN_CODES, ROLE_TEMPLATES, type PlanCode, type RoleCode } from "@/lib/features";
import { formatMoney } from "@/lib/money";
import { stateName } from "@/lib/india";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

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
        <Notice tone="warn">Settings are limited to owners, managers and staff administrators. Ask an owner if you need a change.</Notice>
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
  const branchRows = await db.select().from(branches).where(and(eq(branches.tenantId, tenantId), eq(branches.status, "active"))).orderBy(asc(branches.createdAt));
  const registerRows = await db
    .select({ id: registers.id, name: registers.name, code: registers.code, branchId: registers.branchId, isActive: registers.isActive })
    .from(registers)
    .where(eq(registers.tenantId, tenantId))
    .orderBy(asc(registers.name));
  const moduleRes = await db.execute(sql`select module_code, enabled from tenant_modules where tenant_id = ${tenantId}`);
  const enabled: Record<string, boolean> = {};
  for (const row of moduleRes.rows as { module_code: string; enabled: boolean }[]) enabled[row.module_code] = row.enabled;
  const taxRows = await db.select({ id: taxClasses.id, name: taxClasses.name, kind: taxClasses.kind, rate: taxClasses.rate, isDefault: taxClasses.isDefault }).from(taxClasses).where(and(eq(taxClasses.tenantId, tenantId), eq(taxClasses.status, "active"))).orderBy(asc(taxClasses.name));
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
  const usedBranches = branchRows.length;

  return (
    <div>
      <PageHeader
        eyebrow={`Business · ${tenant.slug}`}
        title="Settings"
        description="What the server enforces for this business. Every section shows only the controls your role is allowed to use; nothing here is decorative."
      />

      {!tenant.onboardingComplete ? (
        <Notice tone="warn" className="mb-5">Onboarding is not complete for this business. Some invoicing steps may be missing. Finish the checklist before live billing.</Notice>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="card p-5 xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-xl text-ink">Business profile &amp; invoicing</h2>
              <p className="mt-1 max-w-2xl text-[0.8rem] leading-relaxed text-ink-faint">
                Legal identity, place of business, GSTIN and pricing policy. Changes apply to future documents; issued invoices
                keep their own seller/customer/tax snapshot. A GSTIN change is allowed here but is not versioned as a new
                registration yet — review before changing mid-year.
              </p>
            </div>
            <Chip tone={tenant.gstin ? "green" : "amber"}>{tenant.gstin ? "GST registered" : "Unregistered · bills of supply"}</Chip>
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
            <p className="text-sm leading-relaxed text-ink-soft">You can view settings but not edit the business profile. settings.write is required (owner or manager).</p>
          )}
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl text-ink">Branches &amp; registers</h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-faint">
            {usedBranches} of {planDef.limits.branches} branches used on the {planDef.name} plan · {registerRows.length} register{registerRows.length === 1 ? "" : "s"} in total.
          </p>
          <div className="mt-4 space-y-3">
            {branchRows.map((b) => (
              <div key={b.id} className="rounded-xl border border-[var(--color-line)] bg-[#fbf8f1] p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink">{b.name} <span className="chip chip-grey ml-1">{b.code}</span></p>
                    <p className="mt-0.5 text-[0.74rem] text-ink-faint">{b.stateCode} · {stateName(b.stateCode)} · {b.timezone}{b.isDefault ? " · default" : ""}</p>
                  </div>
                  {b.id === actor.branchId ? <Chip tone="lime">Your active branch</Chip> : null}
                </div>
                <ul className="mt-2.5 space-y-1.5">
                  {registerRows.filter((r) => r.branchId === b.id).map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 text-[0.8rem]">
                      <span className="text-ink-soft">{r.name} <span className="mono text-[0.7rem] text-ink-faint">({r.code})</span></span>
                      {r.isActive ? <Chip tone="green">Active</Chip> : <Chip tone="grey">Inactive</Chip>}
                    </li>
                  ))}
                  {registerRows.filter((r) => r.branchId === b.id).length === 0 ? <li className="text-[0.78rem] text-ink-faint">No register yet.</li> : null}
                </ul>
              </div>
            ))}
          </div>
          {canSettings ? (
            <div className="mt-5 border-t border-[var(--color-line)] pt-4">
              <BranchRegisterForms slug={tenantSlug} branches={branchRows.map((b) => ({ id: b.id, name: b.name, stateCode: b.stateCode, code: b.code }))} />
            </div>
          ) : (
            <p className="mt-4 border-t border-[var(--color-line)] pt-3 text-[0.78rem] text-ink-faint">Adding branches or registers needs settings.write.</p>
          )}
          <p className="hint mt-3">Branch-level data permissions are not configurable in this release: every member of this business can switch to any active branch. Register archiving is deferred; registers can be created within plan limits.</p>
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl text-ink">Modules &amp; entitlements</h2>
          <p className="mt-1 mb-4 text-[0.8rem] leading-relaxed text-ink-faint">
            Modules are the only features you can switch off without losing history. Disabling a module blocks new writes in it and
            hides its pages; documents already issued stay readable and exportable, and dependent modules must be disabled first.
          </p>
          <ModuleToggles slug={tenantSlug} enabled={Object.fromEntries(MODULE_CODES.map((code) => [code, enabled[code] ?? MODULES[code].core ?? false]))} canManage={canModules} />
          <div className="mt-4 rounded-xl border border-[var(--color-line)] bg-[#fbf8f1] p-3.5 text-[0.8rem] leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">Plan: {planDef.name}</p>
            <p className="mt-1">{planDef.blurb}</p>
            <ul className="mt-2 space-y-1">
              <li>• {planDef.limits.branches} branches · {planDef.limits.registersPerBranch} registers per branch · {planDef.limits.staff} staff logins</li>
              <li>• Price shown on the landing page for planning: {planDef.priceMonthly === 0 ? "free during pilot" : `${formatMoney(String(planDef.priceMonthly), planDef.currency)} per month`}. Subscription billing is not wired into this release; plans exist as limits and metadata.</li>
            </ul>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl text-ink">Staff &amp; roles</h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-faint">
            Roles are the tested templates created with the business. Permissions are enforced on the server for every request,
            page and download, so hiding a button is never the control.
          </p>
          <div className="mt-3 table-wrap">
            <table className="table">
              <thead><tr><th>Member</th><th>Role</th><th>Status</th></tr></thead>
              <tbody>
                {staffRes.map((s) => (
                  <tr key={s.id}>
                    <td><span className="font-medium text-ink">{s.name}</span><span className="mt-0.5 block text-[0.7rem] text-ink-faint">{s.email}</span></td>
                    <td className="text-[0.8rem] text-ink-soft">{s.roleName}{s.email === actor.userEmail ? " (you)" : ""}</td>
                    <td>{s.status === "active" ? <Chip tone="green">Active</Chip> : <Chip tone="grey">Disabled</Chip>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 border-t border-[var(--color-line)] pt-3">
            <h3 className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Role permission sets in use</h3>
            <ul className="mt-2 space-y-2.5">
              {roleCodes.map((code) => {
                const tpl = ROLE_TEMPLATES[code as RoleCode];
                return (
                  <li key={code} className="text-[0.8rem]">
                    <p className="font-semibold text-ink">{tpl.name} <span className="font-normal text-ink-faint">— {tpl.blurb}</span></p>
                    <p className="mt-0.5 text-[0.72rem] leading-relaxed text-ink-faint">{tpl.permissions.length} permissions: {tpl.permissions.join(", ")}</p>
                  </li>
                );
              })}
            </ul>
            <p className="hint mt-3">
              Not editable in this release: inviting staff by email, disabling a member, and custom role allow/deny overrides.
              New staff are added by the platform team under your instruction, and every membership change is audited. Separation of duties
              such as ₹ thresholds and maker-checker approvals is deferred with the approvals settings page.
            </p>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl text-ink">Tax classes</h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-faint">
            GST rates and treatment kinds applied to items. Rates are stored on each class and snapshotted onto every invoice line.
            Effective-dated rate rule packs are a later phase; review these with your tax professional before live use.
          </p>
          <div className="mt-3 table-wrap">
            <table className="table">
              <thead><tr><th>Class</th><th>Treatment</th><th className="text-right">Rate</th><th /></tr></thead>
              <tbody>
                {taxRows.map((t) => (
                  <tr key={t.id}>
                    <td className="font-medium text-ink">{t.name}</td>
                    <td className="text-[0.8rem] text-ink-soft">{t.kind === "gst" ? "GST taxable" : t.kind === "exempt" ? "Exempt" : t.kind === "nil" ? "Nil rated" : "Non-GST supply"}</td>
                    <td className="num text-right">{D_rate(t.rate)}%</td>
                    <td>{t.isDefault ? <Chip tone="lime">Default</Chip> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint mt-3">HSN/SAC codes, rate changes and the e-invoicing settings are managed through the platform/catalogue rollout; editing tax classes in the UI is not enabled in this release.</p>
        </section>
      </div>
    </div>
  );
}

function D_rate(rate: string): string {
  return Number(rate).toFixed(2).replace(/\.?0+$/, "");
}
