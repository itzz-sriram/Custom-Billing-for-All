"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/icons";
import type { SettingsContext, SettingsTabId } from "@/lib/settings/schemas";
import type { TenantSettingsSnapshot } from "@/lib/services/tenant-settings";
import type { AuditRow } from "@/components/platform/TenantSettingsAudit";
import BusinessBillingSettings from "@/components/settings/BusinessBillingSettings";
import AppearanceSettings from "@/components/settings/AppearanceSettings";
import BranchesCountersSettings from "@/components/settings/BranchesCountersSettings";
import ModulesPlanSettings from "@/components/settings/ModulesPlanSettings";
import StaffAccessSettings from "@/components/settings/StaffAccessSettings";
import TaxSystemSettings from "@/components/settings/TaxSystemSettings";

const TABS: { id: SettingsTabId; label: string; icon: string; description: string }[] = [
  { id: "business", label: "Business & billing", icon: "building", description: "Profile, GSTIN, invoice series" },
  { id: "appearance", label: "Appearance", icon: "palette", description: "Theme, colour & print templates" },
  { id: "branches", label: "Branches & counters", icon: "store", description: "Locations and registers" },
  { id: "modules", label: "Modules & plan", icon: "sliders", description: "Features and plan limits" },
  { id: "staff", label: "Staff & access", icon: "users", description: "Members and role permissions" },
  { id: "tax", label: "Tax & system", icon: "database", description: "Tax classes, locale & audit" },
];

export default function SettingsWorkspace({
  context,
  snapshot,
  initialTab,
  basePath,
  auditEvents = [],
}: {
  context: SettingsContext;
  snapshot: TenantSettingsSnapshot;
  initialTab?: string;
  basePath: string;
  auditEvents?: AuditRow[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramTab = searchParams.get("tab") ?? initialTab ?? "business";
  const activeTab: SettingsTabId = TABS.some((t) => t.id === paramTab) ? (paramTab as SettingsTabId) : "business";

  function selectTab(id: SettingsTabId) {
    router.replace(`${basePath}?tab=${id}`, { scroll: false });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <nav aria-label="Settings sections" className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              aria-current={active ? "page" : undefined}
              className={`flex shrink-0 items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-left transition lg:w-full ${
                active
                  ? "bg-[var(--primary)] text-white shadow-sm"
                  : "text-ink-soft hover:bg-[var(--surface-hover)] hover:text-ink"
              }`}
            >
              <Icon name={tab.icon} className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{tab.label}</span>
                <span className={`hidden text-[0.7rem] lg:block ${active ? "text-white/75" : "text-ink-faint"}`}>
                  {tab.description}
                </span>
              </span>
            </button>
          );
        })}
      </nav>

      <section className="card p-5 sm:p-6">
        {activeTab === "business" ? <BusinessBillingSettings context={context} snapshot={snapshot} /> : null}
        {activeTab === "appearance" ? <AppearanceSettings context={context} snapshot={snapshot} /> : null}
        {activeTab === "branches" ? <BranchesCountersSettings context={context} snapshot={snapshot} /> : null}
        {activeTab === "modules" ? <ModulesPlanSettings context={context} snapshot={snapshot} /> : null}
        {activeTab === "staff" ? <StaffAccessSettings context={context} snapshot={snapshot} /> : null}
        {activeTab === "tax" ? (
          <TaxSystemSettings context={context} snapshot={snapshot} auditEvents={auditEvents} />
        ) : null}
      </section>
    </div>
  );
}
