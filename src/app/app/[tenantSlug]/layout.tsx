import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { branches } from "@/db/schema";
import { getActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { navFor } from "@/lib/nav";
import { PLANS } from "@/lib/features";
import AppShell, { type QuickAction } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export default async function TenantLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const result = await getActor(tenantSlug);

  if (!result.actor) {
    if (result.failure === "unauthenticated") {
      redirect(`/login?next=${encodeURIComponent(`/app/${tenantSlug}`)}`);
    }
    if (result.failure === "suspended") {
      return (
        <div className="paper-grain grid min-h-screen place-items-center px-6">
          <div className="card max-w-md p-8 text-center">
            <span className="chip chip-amber">Workspace suspended</span>
            <h1 className="mt-3 font-display text-3xl text-ink">This business is paused</h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-soft">
              Your membership is intact and history is retained, but the workspace is suspended: nobody can issue
              bills, move stock or post entries until the platform team reactivates it.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Link href="/select-business" className="btn btn-primary btn-sm">Business switcher</Link>
              <Link href="/help" className="btn btn-outline btn-sm">Help &amp; limits</Link>
            </div>
          </div>
        </div>
      );
    }
    redirect("/select-business");
  }

  const actor = result.actor;
  const branchRows = await db
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(and(eq(branches.tenantId, actor.tenantId), eq(branches.status, "active")))
    .orderBy(asc(branches.createdAt));
  const plan = actor.planCode in PLANS ? PLANS[actor.planCode as keyof typeof PLANS] : PLANS.starter;
  const base = `/app/${tenantSlug}`;

  const quickActions: QuickAction[] = [];
  if (actor.modules.includes("pos") && can(actor, "sales.finalize")) {
    quickActions.push({
      href: `${base}/pos`,
      label: "New counter sale",
      icon: "store",
      description: "Fast barcode & cash/UPI billing",
    });
  }
  if (actor.modules.includes("invoices") && can(actor, "sales.draft.create")) {
    quickActions.push({
      href: `${base}/invoices/new`,
      label: "New invoice draft",
      icon: "receipt",
      description: "B2B or credit invoice",
    });
  }
  if (can(actor, "catalog.write")) {
    quickActions.push({
      href: `${base}/catalog/new`,
      label: "Add product or service",
      icon: "boxes",
      description: "Quick or advanced item setup",
    });
  }
  if (can(actor, "customers.write")) {
    quickActions.push({
      href: `${base}/customers`,
      label: "Add customer",
      icon: "users",
      description: "Manage party & credit terms",
    });
  }

  return (
    <AppShell
      tenant={{ name: actor.tenantName, slug: actor.tenantSlug, planName: plan.name, roleName: actor.roleName }}
      user={{ name: actor.userName, email: actor.userEmail }}
      branch={{ id: actor.branchId, name: actor.branchName }}
      branches={branchRows}
      businessDate={actor.businessDate}
      nav={navFor(actor, tenantSlug)}
      quickActions={quickActions}
    >
      {children}
    </AppShell>
  );
}
