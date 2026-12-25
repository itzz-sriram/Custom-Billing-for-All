import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tenantAppearance } from "@/db/schema";
import { ApiError } from "@/lib/errors";
import { requirePermission } from "@/lib/guards";
import { requirePlatformTenantCapability, type PlatformTenantContext } from "@/lib/server/platform-context";
import { writeAudit } from "@/lib/services/core";
import type { Actor } from "@/lib/actor";

export type AppearanceDTO = {
  brandName: string | null;
  primaryColor: "forest" | "indigo" | "ocean" | "slate";
  secondaryColor: string;
  theme: "light" | "dark" | "system";
  density: "comfortable" | "compact";
  sidebarCollapsed: boolean;
  productView: "grid" | "list";
  defaultLandingPage: "dashboard" | "pos" | "invoices";
  invoiceTemplate: "standard" | "compact" | "modern";
  receiptTemplate: "thermal_80mm" | "thermal_58mm";
  receiptHeader: string | null;
  receiptFooter: string | null;
  showLogoOnInvoice: boolean;
  showLogoOnReceipt: boolean;
  logoDataUrl: string | null;
  version: number;
  updatedAt: string | null;
};

export const DEFAULT_APPEARANCE: AppearanceDTO = {
  brandName: null,
  primaryColor: "forest",
  secondaryColor: "#d9f27a",
  theme: "light",
  density: "comfortable",
  sidebarCollapsed: false,
  productView: "grid",
  defaultLandingPage: "dashboard",
  invoiceTemplate: "standard",
  receiptTemplate: "thermal_80mm",
  receiptHeader: null,
  receiptFooter: null,
  showLogoOnInvoice: true,
  showLogoOnReceipt: true,
  logoDataUrl: null,
  version: 1,
  updatedAt: null,
};

export type AppearanceUpdateInput = {
  brandName?: string | null;
  primaryColor?: "forest" | "indigo" | "ocean" | "slate";
  secondaryColor?: string;
  theme?: "light" | "dark" | "system";
  density?: "comfortable" | "compact";
  sidebarCollapsed?: boolean;
  productView?: "grid" | "list";
  defaultLandingPage?: "dashboard" | "pos" | "invoices";
  invoiceTemplate?: "standard" | "compact" | "modern";
  receiptTemplate?: "thermal_80mm" | "thermal_58mm";
  receiptHeader?: string | null;
  receiptFooter?: string | null;
  showLogoOnInvoice?: boolean;
  showLogoOnReceipt?: boolean;
  logoDataUrl?: string | null;
  expectedVersion?: number;
  reason?: string;
};

export async function getTenantAppearance(tenantId: string): Promise<AppearanceDTO> {
  const rows = await db
    .select()
    .from(tenantAppearance)
    .where(eq(tenantAppearance.tenantId, tenantId))
    .limit(1);
  const row = rows[0];
  if (!row) return { ...DEFAULT_APPEARANCE };
  return {
    brandName: row.brandName,
    primaryColor: (["forest", "indigo", "ocean", "slate"].includes(row.primaryColor)
      ? row.primaryColor
      : "forest") as AppearanceDTO["primaryColor"],
    secondaryColor: row.secondaryColor,
    theme: (["light", "dark", "system"].includes(row.theme) ? row.theme : "light") as AppearanceDTO["theme"],
    density: (row.density === "compact" ? "compact" : "comfortable") as AppearanceDTO["density"],
    sidebarCollapsed: row.sidebarCollapsed,
    productView: row.productView === "list" ? "list" : "grid",
    defaultLandingPage: (["dashboard", "pos", "invoices"].includes(row.defaultLandingPage)
      ? row.defaultLandingPage
      : "dashboard") as AppearanceDTO["defaultLandingPage"],
    invoiceTemplate: (["standard", "compact", "modern"].includes(row.invoiceTemplate)
      ? row.invoiceTemplate
      : "standard") as AppearanceDTO["invoiceTemplate"],
    receiptTemplate: row.receiptTemplate === "thermal_58mm" ? "thermal_58mm" : "thermal_80mm",
    receiptHeader: row.receiptHeader,
    receiptFooter: row.receiptFooter,
    showLogoOnInvoice: row.showLogoOnInvoice,
    showLogoOnReceipt: row.showLogoOnReceipt,
    logoDataUrl: row.logoDataUrl ?? null,
    version: row.version,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

const MAX_LOGO_BYTES = 200 * 1024;

function validateLogoDataUrl(dataUrl: string): void {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    throw new ApiError("VALIDATION_ERROR", "Logo must be a valid PNG, JPEG, or WEBP base64 image.");
  }
  const declared = match[1];
  let buf: Buffer;
  try {
    buf = Buffer.from(match[2], "base64");
  } catch {
    throw new ApiError("VALIDATION_ERROR", "Logo image encoding is invalid.");
  }
  if (buf.length === 0 || buf.length > MAX_LOGO_BYTES) {
    throw new ApiError("VALIDATION_ERROR", "Decoded logo image must be between 1 byte and 200 KB.");
  }
  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP";

  if ((declared === "png" && !isPng) || (declared === "jpeg" && !isJpeg) || (declared === "webp" && !isWebp)) {
    throw new ApiError("VALIDATION_ERROR", "Logo file contents do not match the declared image format.");
  }
}

function redactForAudit(key: string, value: unknown): unknown {
  if (key === "logoDataUrl") {
    return value ? "[image data redacted]" : null;
  }
  return value;
}

async function applyAppearanceUpdate(
  tenantId: string,
  auditActor: { userId: string; userName: string; actorType: "user" | "platform"; action: string },
  input: AppearanceUpdateInput,
): Promise<AppearanceDTO> {
  if (input.logoDataUrl) {
    validateLogoDataUrl(input.logoDataUrl);
  }
  return db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(tenantAppearance)
      .where(eq(tenantAppearance.tenantId, tenantId))
      .limit(1)
      .for("update");
    const current = existingRows[0];
    const currentVersion = current?.version ?? 1;
    if (input.expectedVersion !== undefined && current && input.expectedVersion !== currentVersion) {
      throw new ApiError(
        "DUPLICATE_REVIEWED",
        "Appearance settings were updated by another user. Reload to review the latest values before saving.",
        { currentVersion },
        409,
      );
    }

    const prev = current
      ? {
          brandName: current.brandName,
          primaryColor: current.primaryColor,
          secondaryColor: current.secondaryColor,
          theme: current.theme,
          density: current.density,
          sidebarCollapsed: current.sidebarCollapsed,
          productView: current.productView,
          defaultLandingPage: current.defaultLandingPage,
          invoiceTemplate: current.invoiceTemplate,
          receiptTemplate: current.receiptTemplate,
          receiptHeader: current.receiptHeader,
          receiptFooter: current.receiptFooter,
          showLogoOnInvoice: current.showLogoOnInvoice,
          showLogoOnReceipt: current.showLogoOnReceipt,
          logoDataUrl: current.logoDataUrl,
        }
      : {
          brandName: DEFAULT_APPEARANCE.brandName,
          primaryColor: DEFAULT_APPEARANCE.primaryColor,
          secondaryColor: DEFAULT_APPEARANCE.secondaryColor,
          theme: DEFAULT_APPEARANCE.theme,
          density: DEFAULT_APPEARANCE.density,
          sidebarCollapsed: DEFAULT_APPEARANCE.sidebarCollapsed,
          productView: DEFAULT_APPEARANCE.productView,
          defaultLandingPage: DEFAULT_APPEARANCE.defaultLandingPage,
          invoiceTemplate: DEFAULT_APPEARANCE.invoiceTemplate,
          receiptTemplate: DEFAULT_APPEARANCE.receiptTemplate,
          receiptHeader: DEFAULT_APPEARANCE.receiptHeader,
          receiptFooter: DEFAULT_APPEARANCE.receiptFooter,
          showLogoOnInvoice: DEFAULT_APPEARANCE.showLogoOnInvoice,
          showLogoOnReceipt: DEFAULT_APPEARANCE.showLogoOnReceipt,
          logoDataUrl: DEFAULT_APPEARANCE.logoDataUrl,
        };

    const next = {
      brandName: input.brandName !== undefined ? input.brandName?.trim() || null : prev.brandName,
      primaryColor: input.primaryColor ?? prev.primaryColor,
      secondaryColor: input.secondaryColor ?? prev.secondaryColor,
      theme: input.theme ?? prev.theme,
      density: input.density ?? prev.density,
      sidebarCollapsed: input.sidebarCollapsed ?? prev.sidebarCollapsed,
      productView: input.productView ?? prev.productView,
      defaultLandingPage: input.defaultLandingPage ?? prev.defaultLandingPage,
      invoiceTemplate: input.invoiceTemplate ?? prev.invoiceTemplate,
      receiptTemplate: input.receiptTemplate ?? prev.receiptTemplate,
      receiptHeader: input.receiptHeader !== undefined ? input.receiptHeader?.trim() || null : prev.receiptHeader,
      receiptFooter: input.receiptFooter !== undefined ? input.receiptFooter?.trim() || null : prev.receiptFooter,
      showLogoOnInvoice: input.showLogoOnInvoice ?? prev.showLogoOnInvoice,
      showLogoOnReceipt: input.showLogoOnReceipt ?? prev.showLogoOnReceipt,
      logoDataUrl: input.logoDataUrl !== undefined ? input.logoDataUrl : prev.logoDataUrl,
    };

    const changedFields = (Object.keys(next) as (keyof typeof next)[]).filter(
      (k) => String(next[k]) !== String(prev[k]),
    );
    const nextVersion = current ? currentVersion + 1 : 1;

    if (!current) {
      await tx.insert(tenantAppearance).values({
        tenantId,
        ...next,
        version: nextVersion,
        updatedBy: auditActor.userId,
        updatedAt: new Date(),
      });
    } else if (changedFields.length > 0) {
      await tx
        .update(tenantAppearance)
        .set({ ...next, version: nextVersion, updatedBy: auditActor.userId, updatedAt: new Date() })
        .where(eq(tenantAppearance.tenantId, tenantId));
    }

    if (changedFields.length > 0 || !current) {
      const previousValues: Record<string, unknown> = {};
      const newValues: Record<string, unknown> = {};
      for (const k of changedFields) {
        previousValues[k] = redactForAudit(k, prev[k]);
        newValues[k] = redactForAudit(k, next[k]);
      }
      await writeAudit(tx, {
        tenantId,
        actorUserId: auditActor.userId,
        actorName: auditActor.userName,
        actorType: auditActor.actorType,
        action: auditActor.action,
        entityType: "tenant_appearance",
        entityId: tenantId,
        summary: `Appearance settings updated: ${changedFields.length ? changedFields.join(", ") : "initialized"}${input.reason ? ` (${input.reason})` : ""}`,
        metadata: { changedFields, previousValues, newValues, reason: input.reason ?? null },
      });
    }

    return {
      brandName: next.brandName,
      primaryColor: next.primaryColor as AppearanceDTO["primaryColor"],
      secondaryColor: next.secondaryColor,
      theme: next.theme as AppearanceDTO["theme"],
      density: next.density as AppearanceDTO["density"],
      sidebarCollapsed: next.sidebarCollapsed,
      productView: next.productView as AppearanceDTO["productView"],
      defaultLandingPage: next.defaultLandingPage as AppearanceDTO["defaultLandingPage"],
      invoiceTemplate: next.invoiceTemplate as AppearanceDTO["invoiceTemplate"],
      receiptTemplate: next.receiptTemplate as AppearanceDTO["receiptTemplate"],
      receiptHeader: next.receiptHeader,
      receiptFooter: next.receiptFooter,
      showLogoOnInvoice: next.showLogoOnInvoice,
      showLogoOnReceipt: next.showLogoOnReceipt,
      logoDataUrl: next.logoDataUrl,
      version: nextVersion,
      updatedAt: new Date().toISOString(),
    };
  });
}

export async function updateTenantAppearance(actor: Actor, input: AppearanceUpdateInput): Promise<AppearanceDTO> {
  requirePermission(actor, "settings.write");
  return applyAppearanceUpdate(
    actor.tenantId,
    { userId: actor.userId, userName: actor.userName, actorType: "user", action: "settings.appearance.updated" },
    input,
  );
}

export async function updateTenantAppearanceAsPlatform(
  ctx: PlatformTenantContext,
  input: AppearanceUpdateInput,
): Promise<AppearanceDTO> {
  requirePlatformTenantCapability(ctx, "settings.appearance.write");
  return applyAppearanceUpdate(
    ctx.tenantId,
    {
      userId: ctx.userId,
      userName: ctx.userName,
      actorType: "platform",
      action: "platform.tenant.appearance.updated",
    },
    input,
  );
}
