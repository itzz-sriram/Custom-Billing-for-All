import { type NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ok, route } from "@/lib/server/api";
import { requirePlatformAdmin } from "@/lib/server/platform-context";

export async function GET(req: NextRequest) {
  return route("platform.tenants.list", async () => {
    await requirePlatformAdmin();
    const sp = req.nextUrl.searchParams;
    const q = (sp.get("q") ?? "").trim().slice(0, 60);
    const status = ["all", "active", "suspended"].includes(sp.get("status") ?? "") ? (sp.get("status") as string) : "all";
    const plan = ["all", "starter", "growth"].includes(sp.get("plan") ?? "") ? (sp.get("plan") as string) : "all";
    const template = ["all", "retail", "food_service", "services", "wholesale"].includes(sp.get("template") ?? "")
      ? (sp.get("template") as string)
      : "all";
    const page = Math.max(1, Math.min(1000, Number.parseInt(sp.get("page") ?? "1", 10) || 1));
    const pageSize = 20;
    const offset = (page - 1) * pageSize;
    const like = `%${q}%`;

    const [countRes, listRes] = await Promise.all([
      db.execute(sql`
        select count(*)::int as total from tenants t
        where (${status} = 'all' or t.status = ${status})
          and (${plan} = 'all' or t.plan_code = ${plan})
          and (${template} = 'all' or t.template = ${template})
          and (${q} = '' or t.name ilike ${like} or t.slug ilike ${like})
      `),
      db.execute(sql`
        select t.id, t.name, t.slug, t.status, t.plan_code, t.template, t.created_at, t.suspended_reason,
          (select count(*)::int from branches b where b.tenant_id = t.id) as branches,
          (select count(*)::int from memberships m where m.tenant_id = t.id) as members,
          (select count(*)::int from invoices i where i.tenant_id = t.id and i.status = 'issued') as invoices,
          (select max(ae.created_at) from audit_events ae where ae.tenant_id = t.id) as last_activity
        from tenants t
        where (${status} = 'all' or t.status = ${status})
          and (${plan} = 'all' or t.plan_code = ${plan})
          and (${template} = 'all' or t.template = ${template})
          and (${q} = '' or t.name ilike ${like} or t.slug ilike ${like})
        order by t.created_at desc
        limit ${pageSize} offset ${offset}
      `),
    ]);

    const total = (countRes.rows as { total: number }[])[0]?.total ?? 0;
    return ok({
      tenants: listRes.rows,
      total,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(total / pageSize)),
    });
  });
}

export const dynamic = "force-dynamic";
