import { type NextRequest } from "next/server";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import { customers, invoices, items, suppliers, variants } from "@/db/schema";
import { apiActor, ok, route } from "@/lib/server/api";
import { can } from "@/lib/actor";

export type SearchResultGroup = {
  kind: "item" | "customer" | "supplier" | "invoice";
  id: string;
  title: string;
  subtitle: string;
  href: string;
};

/**
 * Permission-aware, tenant-isolated global search.
 * Never returns internal cost, margins, or unauthorized entities.
 */
export async function GET(req: NextRequest) {
  return route("search.global", async () => {
    const actor = await apiActor(req);
    const rawQ = (req.nextUrl.searchParams.get("q") ?? "").trim();
    if (rawQ.length < 2) {
      return ok({ results: [] as SearchResultGroup[] });
    }
    const pattern = `%${rawQ.replace(/[%_]/g, "\\$&")}%`;
    const base = `/app/${actor.tenantSlug}`;
    const results: SearchResultGroup[] = [];

    if (can(actor, "catalog.read")) {
      const itemRows = await db
        .select({
          itemId: items.id,
          itemName: items.name,
          sku: variants.sku,
          barcode: variants.barcode,
          salePrice: variants.salePrice,
          type: items.type,
        })
        .from(items)
        .innerJoin(variants, and(eq(variants.itemId, items.id), eq(variants.tenantId, actor.tenantId)))
        .where(
          and(
            eq(items.tenantId, actor.tenantId),
            eq(items.status, "active"),
            or(
              ilike(items.name, pattern),
              ilike(variants.sku, pattern),
              ilike(variants.barcode, pattern),
            ),
          ),
        )
        .limit(5);
      for (const r of itemRows) {
        results.push({
          kind: "item",
          id: r.itemId,
          title: r.itemName,
          subtitle: `${r.sku}${r.barcode ? ` · ${r.barcode}` : ""} · ${r.type}`,
          href: `${base}/catalog?q=${encodeURIComponent(r.sku)}`,
        });
      }
    }

    if (can(actor, "customers.read")) {
      const custRows = await db
        .select({ id: customers.id, name: customers.name, phone: customers.phone, email: customers.email })
        .from(customers)
        .where(
          and(
            eq(customers.tenantId, actor.tenantId),
            or(ilike(customers.name, pattern), ilike(customers.phone, pattern), ilike(customers.email, pattern)),
          ),
        )
        .limit(5);
      for (const r of custRows) {
        results.push({
          kind: "customer",
          id: r.id,
          title: r.name,
          subtitle: [r.phone, r.email].filter(Boolean).join(" · ") || "Customer",
          href: `${base}/customers/${r.id}`,
        });
      }
    }

    if (can(actor, "suppliers.read") && actor.modules.includes("purchases")) {
      const supRows = await db
        .select({ id: suppliers.id, name: suppliers.name, phone: suppliers.phone })
        .from(suppliers)
        .where(
          and(
            eq(suppliers.tenantId, actor.tenantId),
            or(ilike(suppliers.name, pattern), ilike(suppliers.phone, pattern)),
          ),
        )
        .limit(4);
      for (const r of supRows) {
        results.push({
          kind: "supplier",
          id: r.id,
          title: r.name,
          subtitle: r.phone || "Supplier",
          href: `${base}/purchases`,
        });
      }
    }

    if (actor.modules.includes("invoices") && (can(actor, "invoices.read") || can(actor, "sales.read"))) {
      const invRows = await db
        .select({
          id: invoices.id,
          number: invoices.number,
          customerName: invoices.customerName,
          status: invoices.status,
        })
        .from(invoices)
        .where(
          and(
            eq(invoices.tenantId, actor.tenantId),
            or(ilike(invoices.number, pattern), ilike(invoices.customerName, pattern)),
          ),
        )
        .orderBy(desc(invoices.createdAt))
        .limit(5);
      for (const r of invRows) {
        results.push({
          kind: "invoice",
          id: r.id,
          title: r.number ?? "Draft invoice",
          subtitle: `${r.customerName} · ${r.status}`,
          href: `${base}/invoices/${r.id}`,
        });
      }
    }

    return ok({ results });
  });
}

export const dynamic = "force-dynamic";
