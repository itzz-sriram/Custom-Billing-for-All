import { type NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { apiActor, ok, route } from "@/lib/server/api";
import { db } from "@/db";
import { can } from "@/lib/actor";
import { navFor } from "@/lib/nav";

type SearchResult = {
  id: string;
  group: "Pages" | "Products" | "Customers" | "Suppliers" | "Invoices" | "Settings";
  title: string;
  subtitle?: string;
  href: string;
};

/** Permission-aware, tenant-isolated global search across pages, settings, items, customers, suppliers & invoices. */
export async function GET(req: NextRequest) {
  return route("search.global", async () => {
    const actor = await apiActor(req);
    const raw = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
    const q = raw.toLowerCase();
    const base = `/app/${actor.tenantSlug}`;
    const results: SearchResult[] = [];

    // Pages from permission-filtered nav
    const groups = navFor(actor, actor.tenantSlug);
    for (const group of groups) {
      for (const item of group.items) {
        if (!q || item.label.toLowerCase().includes(q) || group.label.toLowerCase().includes(q)) {
          results.push({
            id: `page:${item.href}`,
            group: "Pages",
            title: item.label,
            subtitle: group.label,
            href: item.href,
          });
        }
      }
    }

    // Settings shortcuts if permitted
    if (can(actor, "settings.write") || can(actor, "settings.modules.write") || can(actor, "settings.staff.manage")) {
      const settingsTabs = [
        { key: "general", title: "General settings", sub: "Business name, address, contact & currency" },
        { key: "appearance", title: "Appearance settings", sub: "Theme, accent color & display density" },
        { key: "billing", title: "Billing & tax settings", sub: "GSTIN, invoice series, rounding & discounts" },
        { key: "branches", title: "Branches & registers", sub: "Add branches and counter registers" },
        { key: "modules", title: "Module configuration", sub: "Enable or disable business modules" },
        { key: "staff", title: "Staff & access", sub: "Roles and permission overview" },
        { key: "data", title: "Data & system", sub: "Exports, tax classes & limits" },
      ];
      for (const tab of settingsTabs) {
        if (!q || tab.title.toLowerCase().includes(q) || tab.sub.toLowerCase().includes(q)) {
          results.push({
            id: `settings:${tab.key}`,
            group: "Settings",
            title: tab.title,
            subtitle: tab.sub,
            href: `${base}/settings?tab=${tab.key}`,
          });
        }
      }
    }

    if (raw.length >= 2) {
      const like = `%${raw}%`;

      if (can(actor, "catalog.read")) {
        const res = await db.execute(sql`
          select v.id, i.name as item_name, v.sku, v.barcode, v.sale_price::text as sale_price, i.unit_code
          from variants v
          join items i on i.id = v.item_id and i.tenant_id = v.tenant_id
          where v.tenant_id = ${actor.tenantId} and v.status = 'active' and i.status = 'active'
            and (i.name ilike ${like} or v.sku ilike ${like} or coalesce(v.barcode, '') ilike ${like})
          order by i.name
          limit 6
        `);
        for (const r of res.rows as { id: string; item_name: string; sku: string; barcode: string | null; sale_price: string; unit_code: string }[]) {
          results.push({
            id: `item:${r.id}`,
            group: "Products",
            title: r.item_name,
            subtitle: `${r.sku}${r.barcode ? ` · ${r.barcode}` : ""} · ${actor.currency} ${Number(r.sale_price).toFixed(2)} / ${r.unit_code}`,
            href: actor.modules.includes("pos") && can(actor, "sales.quote") ? `${base}/pos` : `${base}/catalog`,
          });
        }
      }

      if (can(actor, "customers.read")) {
        const res = await db.execute(sql`
          select id, name, phone, gstin
          from customers
          where tenant_id = ${actor.tenantId} and status = 'active'
            and (name ilike ${like} or coalesce(phone, '') ilike ${like} or coalesce(gstin, '') ilike ${like})
          order by name
          limit 5
        `);
        for (const r of res.rows as { id: string; name: string; phone: string | null; gstin: string | null }[]) {
          results.push({
            id: `customer:${r.id}`,
            group: "Customers",
            title: r.name,
            subtitle: [r.phone, r.gstin].filter(Boolean).join(" · ") || "Customer",
            href: `${base}/customers/${r.id}`,
          });
        }
      }

      if (can(actor, "suppliers.read") && actor.modules.includes("purchases")) {
        const res = await db.execute(sql`
          select id, name, phone
          from suppliers
          where tenant_id = ${actor.tenantId} and status = 'active'
            and (name ilike ${like} or coalesce(phone, '') ilike ${like})
          order by name
          limit 4
        `);
        for (const r of res.rows as { id: string; name: string; phone: string | null }[]) {
          results.push({
            id: `supplier:${r.id}`,
            group: "Suppliers",
            title: r.name,
            subtitle: r.phone || "Supplier",
            href: `${base}/purchases`,
          });
        }
      }

      if (actor.modules.includes("invoices") && (can(actor, "invoices.read") || can(actor, "sales.read"))) {
        const res = await db.execute(sql`
          select id, number, customer_name, grand_total::text as grand_total, status, currency
          from invoices
          where tenant_id = ${actor.tenantId} and branch_id = ${actor.branchId}
            and (coalesce(number, '') ilike ${like} or customer_name ilike ${like})
          order by created_at desc
          limit 5
        `);
        for (const r of res.rows as { id: string; number: string | null; customer_name: string; grand_total: string; status: string; currency: string }[]) {
          results.push({
            id: `invoice:${r.id}`,
            group: "Invoices",
            title: r.number ?? "Draft invoice",
            subtitle: `${r.customer_name} · ${r.currency} ${Number(r.grand_total).toFixed(2)} · ${r.status}`,
            href: `${base}/invoices/${r.id}`,
          });
        }
      }
    }

    return ok({ results: results.slice(0, 24) });
  });
}

export const dynamic = "force-dynamic";
