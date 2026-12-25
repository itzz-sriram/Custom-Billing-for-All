import { z } from "zod";
import { STATE_CODES } from "@/lib/india";

export const SETTINGS_TAB_IDS = ["business", "appearance", "branches", "modules", "staff", "tax"] as const;
export type SettingsTabId = (typeof SETTINGS_TAB_IDS)[number];

export type SettingsContext =
  | { mode: "tenant"; tenantId: string; tenantSlug: string }
  | { mode: "platform"; tenantId: string; tenantSlug: string };

export const businessSettingsSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    legalName: z.string().trim().max(120).nullable().optional(),
    addressLine: z.string().trim().max(160).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    pincode: z.string().trim().max(12).nullable().optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    email: z.string().trim().max(160).nullable().optional(),
    stateCode: z.string().trim().length(2).refine((v) => STATE_CODES.has(v), "Choose a valid GST state code").optional(),
    gstin: z.string().trim().max(20).nullable().optional(),
    pricesIncludeTax: z.boolean().optional(),
    invoiceRounding: z.enum(["none", "nearest"]).optional(),
    discountApprovalPercent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/).optional(),
    invoiceSeries: z.string().regex(/^[A-Z0-9]{2,6}$/).optional(),
    defaultInvoiceNotes: z.string().trim().max(500).nullable().optional(),
    reason: z.string().trim().max(300).optional(),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict();

export const appearanceSettingsSchema = z
  .object({
    brandName: z.string().trim().max(80).nullable().optional(),
    primaryColor: z.enum(["forest", "indigo", "ocean", "slate"]).optional(),
    secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    theme: z.enum(["light", "dark", "system"]).optional(),
    density: z.enum(["comfortable", "compact"]).optional(),
    sidebarCollapsed: z.boolean().optional(),
    productView: z.enum(["grid", "list"]).optional(),
    defaultLandingPage: z.enum(["dashboard", "pos", "invoices"]).optional(),
    invoiceTemplate: z.enum(["standard", "compact", "modern"]).optional(),
    receiptTemplate: z.enum(["thermal_80mm", "thermal_58mm"]).optional(),
    receiptHeader: z.string().trim().max(160).nullable().optional(),
    receiptFooter: z.string().trim().max(240).nullable().optional(),
    showLogoOnInvoice: z.boolean().optional(),
    showLogoOnReceipt: z.boolean().optional(),
    logoDataUrl: z
      .string()
      .max(300_000, "Logo image is too large (max ~200 KB).")
      .refine(
        (v) => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v),
        "Logo must be a valid PNG, JPEG, or WEBP image.",
      )
      .nullable()
      .optional(),
    expectedVersion: z.number().int().positive().optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const branchCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    stateCode: z.string().trim().length(2).refine((v) => STATE_CODES.has(v), "Choose a valid GST state code"),
    code: z.string().trim().max(8).nullable().optional(),
    address: z.string().trim().max(200).nullable().optional(),
    timezone: z.string().trim().max(64).nullable().optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();

export const branchUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    code: z.string().trim().min(1).max(8).optional(),
    stateCode: z.string().trim().length(2).refine((v) => STATE_CODES.has(v), "Choose a valid GST state code").optional(),
    address: z.string().trim().max(200).nullable().optional(),
    timezone: z.string().trim().max(64).optional(),
    isDefault: z.boolean().optional(),
    status: z.enum(["active", "archived"]).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const registerCreateSchema = z
  .object({
    branchId: z.string().uuid(),
    name: z.string().trim().min(2).max(60),
    code: z.string().trim().max(8).nullable().optional(),
  })
  .strict();

export const registerUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    code: z.string().trim().min(1).max(8).optional(),
    isActive: z.boolean().optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const moduleToggleSchema = z
  .object({
    module: z.string().min(2).max(30),
    enabled: z.boolean(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const planUpdateSchema = z
  .object({
    planCode: z.enum(["starter", "growth"]),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

export const staffAddSchema = z
  .object({
    email: z.string().trim().email().max(160),
    roleId: z.string().uuid(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const staffUpdateSchema = z
  .object({
    roleId: z.string().uuid().optional(),
    status: z.enum(["active", "disabled"]).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const rolePermissionsUpdateSchema = z
  .object({
    permissions: z.array(z.string().min(2).max(80)).max(100),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const taxClassCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    kind: z.enum(["gst", "exempt", "nil", "non_gst"]),
    rate: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/),
    hsnSac: z.string().trim().max(16).nullable().optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();

export const taxClassUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    hsnSac: z.string().trim().max(16).nullable().optional(),
    isDefault: z.boolean().optional(),
    status: z.enum(["active", "archived"]).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const taxSettingsSchema = z
  .object({
    gstin: z.string().trim().max(20).nullable().optional(),
    stateCode: z.string().trim().length(2).refine((v) => STATE_CODES.has(v), "Choose a valid GST state code").optional(),
    pricesIncludeTax: z.boolean().optional(),
    invoiceRounding: z.enum(["none", "nearest"]).optional(),
    reason: z.string().trim().max(300).optional(),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict();

export const systemSettingsSchema = z
  .object({
    timezone: z.string().trim().min(3).max(64).optional(),
    locale: z.string().trim().min(2).max(16).optional(),
    currency: z.string().trim().min(3).max(4).optional(),
    fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
    reason: z.string().trim().max(300).optional(),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict();
