import type { SettingsContext } from "@/lib/settings/schemas";

export function businessSettingsEndpoint(ctx: SettingsContext): string {
  return ctx.mode === "platform"
    ? `/api/v1/platform/tenants/${ctx.tenantId}/settings/business`
    : "/api/v1/settings/business";
}

export function appearanceSettingsEndpoint(ctx: SettingsContext): string {
  return ctx.mode === "platform"
    ? `/api/v1/platform/tenants/${ctx.tenantId}/settings/appearance`
    : "/api/v1/settings/appearance";
}

export function modulesSettingsEndpoint(ctx: SettingsContext): string {
  return ctx.mode === "platform"
    ? `/api/v1/platform/tenants/${ctx.tenantId}/settings/modules`
    : "/api/v1/settings/modules";
}

export function planSettingsEndpoint(ctx: SettingsContext): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/settings/plan`;
}

export function branchesEndpoint(ctx: SettingsContext): string {
  return ctx.mode === "platform"
    ? `/api/v1/platform/tenants/${ctx.tenantId}/branches`
    : "/api/v1/branches";
}

export function branchItemEndpoint(ctx: SettingsContext, branchId: string): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/branches/${branchId}`;
}

export function registersEndpoint(ctx: SettingsContext): string {
  return ctx.mode === "platform"
    ? `/api/v1/platform/tenants/${ctx.tenantId}/registers`
    : "/api/v1/registers";
}

export function registerItemEndpoint(ctx: SettingsContext, registerId: string): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/registers/${registerId}`;
}

export function staffEndpoint(ctx: SettingsContext): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/staff`;
}

export function staffMemberEndpoint(ctx: SettingsContext, membershipId: string): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/staff/${membershipId}`;
}

export function roleEndpoint(ctx: SettingsContext, roleId: string): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/roles/${roleId}`;
}

export function taxSettingsEndpoint(ctx: SettingsContext): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/settings/tax`;
}

export function systemSettingsEndpoint(ctx: SettingsContext): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/settings/system`;
}

export function taxClassesEndpoint(ctx: SettingsContext): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/tax-classes`;
}

export function taxClassItemEndpoint(ctx: SettingsContext, taxClassId: string): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/tax-classes/${taxClassId}`;
}

export function auditEndpoint(ctx: SettingsContext): string {
  return `/api/v1/platform/tenants/${ctx.tenantId}/audit`;
}

export function tenantHeaderFor(ctx: SettingsContext): string | undefined {
  return ctx.mode === "tenant" ? ctx.tenantSlug : undefined;
}
