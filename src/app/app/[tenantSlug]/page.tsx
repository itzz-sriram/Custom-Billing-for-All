import { redirect } from "next/navigation";
import { getActor } from "@/lib/server/context";
import { can } from "@/lib/actor";
import { getTenantAppearance } from "@/lib/services/appearance";

export const dynamic = "force-dynamic";

export default async function TenantIndex({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const result = await getActor(tenantSlug);
  if (!result.actor) redirect(`/app/${tenantSlug}/dashboard`);

  const actor = result.actor;
  const appearance = await getTenantAppearance(actor.tenantId);

  if (
    appearance.defaultLandingPage === "pos" &&
    actor.modules.includes("pos") &&
    (can(actor, "sales.finalize") || can(actor, "sales.quote"))
  ) {
    redirect(`/app/${tenantSlug}/pos`);
  }
  if (
    appearance.defaultLandingPage === "invoices" &&
    actor.modules.includes("invoices") &&
    (can(actor, "invoices.read") || can(actor, "sales.read"))
  ) {
    redirect(`/app/${tenantSlug}/invoices`);
  }
  redirect(`/app/${tenantSlug}/dashboard`);
}
