"use client";

import Link from "next/link";
import { useState } from "react";
import { Chip, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";
import { templateFor } from "@/lib/features";

export default function TenantManagementHeader({
  tenant,
}: {
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    planCode: string;
    template: string;
    createdAt: string;
    updatedAt: string;
  };
}) {
  const [copied, setCopied] = useState(false);
  const initials = tenant.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  async function copyId() {
    try {
      await navigator.clipboard.writeText(tenant.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="mb-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/platform/tenants" className="btn btn-ghost btn-sm -ml-2">
          <Icon name="arrowLeft" className="h-4 w-4" /> Back to tenants
        </Link>
        <div className="flex items-center gap-2">
          <button type="button" onClick={copyId} className="btn btn-outline btn-sm mono text-[0.7rem]">
            <Icon name={copied ? "check" : "copy"} className="h-3.5 w-3.5" />
            {copied ? "Copied ID" : tenant.id.slice(0, 8) + "…"}
          </button>
          <Chip tone={tenant.status === "active" ? "green" : "red"}>
            {tenant.status === "active" ? "Active" : "Suspended"}
          </Chip>
        </div>
      </div>

      <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[var(--primary)] font-display text-lg font-bold text-white">
            {initials || "B"}
          </span>
          <div>
            <h1 className="font-display text-2xl leading-tight text-ink sm:text-3xl">{tenant.name}</h1>
            <p className="mt-0.5 text-xs text-ink-faint">
              /{tenant.slug} · {tenant.planCode === "growth" ? "Growth" : "Starter pilot"} · {templateFor(tenant.template).name}
            </p>
          </div>
        </div>
        <div className="text-left text-xs text-ink-faint sm:text-right">
          <p>Created {new Date(tenant.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</p>
          <p className="mt-0.5">Last updated {new Date(tenant.updatedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</p>
        </div>
      </div>

      <Notice tone="warn">
        <strong>Super Admin Mode:</strong> You are managing this business as a Super Admin. Changes will affect{" "}
        <strong>{tenant.name}</strong> and will be recorded in the audit history. Operational data (invoices, customers, journals) remains restricted.
      </Notice>
    </div>
  );
}
