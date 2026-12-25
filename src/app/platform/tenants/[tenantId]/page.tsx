import { redirect } from "next/navigation";

export default async function PlatformTenantIndexPage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  const { tenantId } = await params;
  redirect(`/platform/tenants/${tenantId}/settings`);
}
