import Link from "next/link";
import { and, eq, asc } from "drizzle-orm";
import type { Metadata } from "next";
import { db } from "@/db";
import { taxClasses } from "@/db/schema";
import { requirePageActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { PageHeader, Notice } from "@/components/ui";
import { Icon } from "@/components/icons";
import NewItemForm from "@/components/catalog/NewItemForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New item" };

export default async function NewItemPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const actor = await requirePageActor(tenantSlug);
  const base = `/app/${tenantSlug}`;
  if (!can(actor, "catalog.write")) {
    return (
      <div>
        <PageHeader eyebrow="Catalogue" title="New item" />
        <Notice tone="warn">Your role cannot add catalogue items. Ask the owner for catalog.write.</Notice>
      </div>
    );
  }
  const taxRows = await db
    .select({ id: taxClasses.id, name: taxClasses.name, kind: taxClasses.kind, rate: taxClasses.rate })
    .from(taxClasses)
    .where(and(eq(taxClasses.tenantId, actor.tenantId), eq(taxClasses.status, "active")))
    .orderBy(asc(taxClasses.name));
  const canCost = can(actor, "catalog.cost.read");
  const canOpening = can(actor, "inventory.adjust") && actor.modules.includes("inventory") && canCost;

  return (
    <div>
      <PageHeader
        eyebrow="Catalogue"
        title="New item"
        description="One item, one default SKU. Products may track stock; services never do."
        actions={
          <Link href={`${base}/catalog`} className="btn btn-outline btn-sm">
            <Icon name="chevron" className="h-4 w-4 rotate-180" /> Catalogue
          </Link>
        }
      />
      {taxRows.length === 0 ? (
        <Notice tone="warn" className="mb-4">No active tax classes are configured for this business.</Notice>
      ) : (
        <NewItemForm
          slug={tenantSlug}
          taxClasses={taxRows.map((t) => ({ id: t.id, name: t.name, kind: t.kind, rate: t.rate }))}
          canCost={canCost}
          canOpening={canOpening}
          branchName={actor.branchName}
        />
      )}
    </div>
  );
}
