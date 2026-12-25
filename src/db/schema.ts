import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  numeric,
  date,
  smallint,
  jsonb,
  uniqueIndex,
  index,
  check,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/**
 * Universal Billing — single PostgreSQL schema, table-name prefixed by bounded context.
 * Money: numeric(20,4) stored as decimal strings, NEVER floats.
 * Quantity: numeric(18,6). Percent: numeric(9,4).
 * Every operational table carries tenant_id. Application-layer tenant scoping is
 * mandatory in every service; DB RLS is tracked as a known gap in docs/security-model.md.
 */

const money = (name: string) => numeric(name, { precision: 20, scale: 4 });
const qtyCol = (name: string) => numeric(name, { precision: 18, scale: 6 });
const pct = (name: string) => numeric(name, { precision: 9, scale: 4 });
const ts = (name: string) => timestamp(name, { withTimezone: true });

/* ------------------------------------------------------------------ identity */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
    locale: text("locale").notNull().default("en-IN"),
    lastLoginAt: ts("last_login_at"),
    disabledAt: ts("disabled_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    userAgent: text("user_agent"),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sessions_token_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------- tenancy */

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    status: text("status").notNull().default("active"),
    country: text("country").notNull().default("IN"),
    currency: text("currency").notNull().default("INR"),
    currencyDecimals: smallint("currency_decimals").notNull().default(2),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    locale: text("locale").notNull().default("en-IN"),
    /** GSTIN of the primary registration. NULL => unregistered => bill of supply, no GST. */
    gstin: text("gstin"),
    stateCode: text("state_code").notNull().default("33"),
    pricesIncludeTax: boolean("prices_include_tax").notNull().default(false),
    fiscalYearStartMonth: smallint("fiscal_year_start_month").notNull().default(4),
    invoiceRounding: text("invoice_rounding").notNull().default("none"),
    invoiceSeries: text("invoice_series").notNull().default("INV"),
    discountApprovalPercent: numeric("discount_approval_percent", { precision: 5, scale: 2 })
      .notNull()
      .default("10"),
    planCode: text("plan_code").notNull().default("starter"),
    template: text("template").notNull().default("retail"),
    industryLabel: text("industry_label"),
    phone: text("phone"),
    email: text("email"),
    addressLine: text("address_line"),
    city: text("city"),
    pincode: text("pincode"),
    suspendedReason: text("suspended_reason"),
    suspendedAt: ts("suspended_at"),
    ownerUserId: uuid("owner_user_id").references(() => users.id),
    onboardingComplete: boolean("onboarding_complete").notNull().default(false),
    defaultInvoiceNotes: text("default_invoice_notes"),
    settingsVersion: integer("settings_version").notNull().default(1),
    clientRequestId: text("client_request_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tenants_slug_uq").on(t.slug),
    uniqueIndex("tenants_client_request_uq").on(t.clientRequestId),
    check("tenants_status_ck", sql`status in ('active','suspended')`),
    check("tenants_rounding_ck", sql`invoice_rounding in ('none','nearest')`),
    check("tenants_currency_decimals_ck", sql`currency_decimals between 0 and 4`),
  ],
);

export const roles = pgTable(
  "roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    isSystem: boolean("is_system").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("roles_tenant_code_uq").on(t.tenantId, t.code)],
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
    effect: text("effect").notNull().default("allow"),
  },
  (t) => [
    uniqueIndex("role_permissions_uq").on(t.roleId, t.permission),
    check("role_permissions_effect_ck", sql`effect in ('allow','deny')`),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id),
    status: text("status").notNull().default("active"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("memberships_tenant_user_uq").on(t.tenantId, t.userId),
    index("memberships_user_idx").on(t.userId),
    check("memberships_status_ck", sql`status in ('active','disabled')`),
  ],
);

export const tenantModules = pgTable(
  "tenant_modules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    moduleCode: text("module_code").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id),
  },
  (t) => [uniqueIndex("tenant_modules_uq").on(t.tenantId, t.moduleCode)],
);

export const tenantAppearance = pgTable(
  "tenant_appearance",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    brandName: text("brand_name"),
    primaryColor: text("primary_color").notNull().default("forest"),
    secondaryColor: text("secondary_color").notNull().default("#d9f27a"),
    theme: text("theme").notNull().default("light"),
    density: text("density").notNull().default("comfortable"),
    sidebarCollapsed: boolean("sidebar_collapsed").notNull().default(false),
    productView: text("product_view").notNull().default("grid"),
    defaultLandingPage: text("default_landing_page").notNull().default("dashboard"),
    invoiceTemplate: text("invoice_template").notNull().default("standard"),
    receiptTemplate: text("receipt_template").notNull().default("thermal_80mm"),
    receiptHeader: text("receipt_header"),
    receiptFooter: text("receipt_footer"),
    showLogoOnInvoice: boolean("show_logo_on_invoice").notNull().default(true),
    showLogoOnReceipt: boolean("show_logo_on_receipt").notNull().default(true),
    logoDataUrl: text("logo_data_url"),
    version: integer("version").notNull().default(1),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id),
  },
  (t) => [
    uniqueIndex("tenant_appearance_tenant_uq").on(t.tenantId),
    check("tenant_appearance_theme_ck", sql`theme in ('light','dark','system')`),
    check("tenant_appearance_density_ck", sql`density in ('comfortable','compact')`),
    check("tenant_appearance_color_ck", sql`primary_color in ('forest','indigo','ocean','slate')`),
  ],
);

export const staffInvitations = pgTable(
  "staff_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id),
    tokenHash: text("token_hash").notNull(),
    status: text("status").notNull().default("pending"),
    expiresAt: ts("expires_at").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    acceptedBy: uuid("accepted_by").references(() => users.id),
    acceptedAt: ts("accepted_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("staff_invitations_token_uq").on(t.tokenHash),
    index("staff_invitations_tenant_idx").on(t.tenantId, t.status),
    check("staff_invitations_status_ck", sql`status in ('pending','accepted','cancelled')`),
  ],
);

export const branches = pgTable(
  "branches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    stateCode: text("state_code").notNull(),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    address: text("address"),
    isDefault: boolean("is_default").notNull().default(false),
    status: text("status").notNull().default("active"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("branches_tenant_code_uq").on(t.tenantId, t.code),
    check("branches_status_ck", sql`status in ('active','archived')`),
  ],
);

export const registers = pgTable(
  "registers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    name: text("name").notNull(),
    code: text("code").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("registers_tenant_branch_code_uq").on(t.tenantId, t.branchId, t.code)],
);

export const shifts = pgTable(
  "shifts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    registerId: uuid("register_id")
      .notNull()
      .references(() => registers.id),
    openedBy: uuid("opened_by")
      .notNull()
      .references(() => users.id),
    openedAt: ts("opened_at").notNull().defaultNow(),
    openingFloat: money("opening_float").notNull().default("0"),
    status: text("status").notNull().default("open"),
    closedAt: ts("closed_at"),
    closedBy: uuid("closed_by").references(() => users.id),
    countedCash: money("counted_cash"),
    expectedCash: money("expected_cash"),
    difference: money("difference"),
    notes: text("notes"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("shifts_one_open_per_register_uq").on(t.registerId).where(sql`status = 'open'`),
    index("shifts_tenant_status_idx").on(t.tenantId, t.status),
    check("shifts_status_ck", sql`status in ('open','closed')`),
    check("shifts_float_ck", sql`opening_float >= 0`),
  ],
);

export const numberSequences = pgTable(
  "number_sequences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    docType: text("doc_type").notNull(),
    series: text("series").notNull(),
    fiscalYear: text("fiscal_year").notNull(),
    nextNumber: integer("next_number").notNull().default(1),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("number_sequences_uq").on(t.tenantId, t.docType, t.series, t.fiscalYear)],
);

/* --------------------------------------------------------------------- taxes */

export const taxClasses = pgTable(
  "tax_classes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("gst"),
    rate: pct("rate").notNull().default("0"),
    hsnSac: text("hsn_sac"),
    isDefault: boolean("is_default").notNull().default(false),
    status: text("status").notNull().default("active"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tax_classes_tenant_name_uq").on(t.tenantId, t.name),
    check("tax_classes_kind_ck", sql`kind in ('gst','exempt','nil','non_gst')`),
    check("tax_classes_rate_ck", sql`rate >= 0 and rate <= 100`),
  ],
);

/* ------------------------------------------------------------------- catalog */

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => categories.id),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("categories_tenant_name_uq").on(t.tenantId, t.name)],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    name: text("name").notNull(),
    type: text("type").notNull().default("product"),
    categoryId: uuid("category_id").references(() => categories.id),
    taxClassId: uuid("tax_class_id")
      .notNull()
      .references(() => taxClasses.id),
    unitCode: text("unit_code").notNull().default("PCS"),
    trackStock: boolean("track_stock").notNull().default(true),
    description: text("description"),
    status: text("status").notNull().default("active"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("items_tenant_status_idx").on(t.tenantId, t.status),
    check("items_type_ck", sql`type in ('product','service')`),
    check("items_status_ck", sql`status in ('active','archived')`),
    check("items_service_no_stock_ck", sql`type = 'product' or track_stock = false`),
  ],
);

export const variants = pgTable(
  "variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id),
    name: text("name").notNull().default("Default"),
    sku: text("sku").notNull(),
    barcode: text("barcode"),
    salePrice: money("sale_price").notNull().default("0"),
    purchaseCost: money("purchase_cost").notNull().default("0"),
    reorderLevel: qtyCol("reorder_level").notNull().default("0"),
    isDefault: boolean("is_default").notNull().default(true),
    status: text("status").notNull().default("active"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("variants_tenant_sku_uq").on(t.tenantId, t.sku),
    uniqueIndex("variants_tenant_barcode_uq").on(t.tenantId, t.barcode),
    index("variants_tenant_item_idx").on(t.tenantId, t.itemId),
    check("variants_price_ck", sql`sale_price >= 0 and purchase_cost >= 0`),
    check("variants_status_ck", sql`status in ('active','archived')`),
  ],
);

/* ----------------------------------------------------------- parties (CRM/AP) */

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    name: text("name").notNull(),
    phone: text("phone"),
    email: text("email"),
    gstin: text("gstin"),
    stateCode: text("state_code"),
    billingAddress: text("billing_address"),
    creditLimit: money("credit_limit").notNull().default("0"),
    creditDays: integer("credit_days").notNull().default(0),
    status: text("status").notNull().default("active"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("customers_tenant_name_idx").on(t.tenantId, t.name),
    check("customers_credit_ck", sql`credit_limit >= 0 and credit_days >= 0`),
    check("customers_status_ck", sql`status in ('active','archived')`),
  ],
);

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    name: text("name").notNull(),
    phone: text("phone"),
    email: text("email"),
    gstin: text("gstin"),
    stateCode: text("state_code"),
    address: text("address"),
    payableDays: integer("payable_days").notNull().default(0),
    status: text("status").notNull().default("active"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("suppliers_tenant_name_idx").on(t.tenantId, t.name),
    check("suppliers_status_ck", sql`status in ('active','archived')`),
  ],
);

/* ---------------------------------------------------------------- sales meta */

export const salesQuotes = pgTable(
  "sales_quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id").notNull(),
    registerId: uuid("register_id"),
    createdBy: uuid("created_by").references(() => users.id),
    inputHash: text("input_hash").notNull(),
    quoteHash: text("quote_hash").notNull(),
    payload: jsonb("payload").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("sales_quotes_tenant_idx").on(t.tenantId, t.createdAt)],
);

export const heldCarts = pgTable(
  "held_carts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id").notNull(),
    registerId: uuid("register_id"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    label: text("label").notNull(),
    customerId: uuid("customer_id").references(() => customers.id),
    payload: jsonb("payload").notNull(),
    status: text("status").notNull().default("held"),
    expiresAt: ts("expires_at").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("held_carts_tenant_status_idx").on(t.tenantId, t.status),
    check("held_carts_status_ck", sql`status in ('held','resumed','abandoned','expired')`),
  ],
);

/* ---------------------------------------------------------- sales documents */

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    registerId: uuid("register_id").references(() => registers.id),
    shiftId: uuid("shift_id").references(() => shifts.id),
    number: text("number"),
    docType: text("doc_type").notNull().default("tax_invoice"),
    status: text("status").notNull().default("draft"),
    customerId: uuid("customer_id").references(() => customers.id),
    customerName: text("customer_name").notNull().default("Walk-in customer"),
    customerGstin: text("customer_gstin"),
    customerSnapshot: jsonb("customer_snapshot"),
    sellerSnapshot: jsonb("seller_snapshot").notNull(),
    placeOfSupplyState: text("place_of_supply_state"),
    supplyType: text("supply_type").notNull().default("none"),
    currency: text("currency").notNull().default("INR"),
    invoiceDate: date("invoice_date").notNull(),
    dueDate: date("due_date"),
    fiscalYear: text("fiscal_year").notNull(),
    issuedAt: ts("issued_at"),
    subtotal: money("subtotal").notNull().default("0"),
    discountTotal: money("discount_total").notNull().default("0"),
    discountKind: text("discount_kind"),
    discountValue: numeric("discount_value", { precision: 20, scale: 4 }),
    discountReason: text("discount_reason"),
    taxableTotal: money("taxable_total").notNull().default("0"),
    exemptTotal: money("exempt_total").notNull().default("0"),
    taxTotal: money("tax_total").notNull().default("0"),
    roundingAdjustment: money("rounding_adjustment").notNull().default("0"),
    grandTotal: money("grand_total").notNull().default("0"),
    cogsTotal: money("cogs_total").notNull().default("0"),
    costComplete: boolean("cost_complete").notNull().default(true),
    notes: text("notes"),
    source: text("source").notNull().default("pos"),
    pricingVersion: text("pricing_version").notNull().default("ub-pricing-1"),
    pricingHash: text("pricing_hash"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    finalizedBy: uuid("finalized_by").references(() => users.id),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("invoices_tenant_number_uq").on(t.tenantId, t.number),
    index("invoices_tenant_date_idx").on(t.tenantId, t.invoiceDate),
    index("invoices_tenant_customer_idx").on(t.tenantId, t.customerId),
    index("invoices_tenant_branch_idx").on(t.tenantId, t.branchId, t.status),
    check("invoices_doc_type_ck", sql`doc_type in ('tax_invoice','bill_of_supply')`),
    check("invoices_status_ck", sql`status in ('draft','issued','voided')`),
    check("invoices_source_ck", sql`source in ('pos','manual')`),
    check(
      "invoices_nonneg_ck",
      sql`subtotal >= 0 and discount_total >= 0 and taxable_total >= 0 and exempt_total >= 0 and tax_total >= 0 and grand_total >= 0`,
    ),
    check(
      "invoices_issued_ck",
      sql`status = 'draft' or (number is not null and issued_at is not null and finalized_by is not null)`,
    ),
  ],
);

export const invoiceLines = pgTable(
  "invoice_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    lineNo: integer("line_no").notNull(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    itemName: text("item_name").notNull(),
    sku: text("sku").notNull(),
    hsnSac: text("hsn_sac"),
    unitCode: text("unit_code").notNull(),
    quantity: qtyCol("quantity").notNull(),
    unitPrice: money("unit_price").notNull(),
    grossAmount: money("gross_amount").notNull(),
    allocatedDiscount: money("allocated_discount").notNull().default("0"),
    netAmount: money("net_amount").notNull(),
    taxableAmount: money("taxable_amount").notNull(),
    taxTreatment: text("tax_treatment").notNull().default("taxable"),
    taxName: text("tax_name").notNull().default("GST"),
    taxRate: pct("tax_rate").notNull().default("0"),
    cgst: money("cgst").notNull().default("0"),
    sgst: money("sgst").notNull().default("0"),
    igst: money("igst").notNull().default("0"),
    taxAmount: money("tax_amount").notNull().default("0"),
    lineTotal: money("line_total").notNull(),
    unitCost: money("unit_cost").notNull().default("0"),
    costTotal: money("cost_total").notNull().default("0"),
    costKnown: boolean("cost_known").notNull().default(true),
    trackStock: boolean("track_stock").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("invoice_lines_invoice_line_uq").on(t.invoiceId, t.lineNo),
    index("invoice_lines_tenant_variant_idx").on(t.tenantId, t.variantId),
    check("invoice_lines_qty_ck", sql`quantity > 0`),
    check("invoice_lines_totals_ck", sql`gross_amount >= 0 and line_total >= 0 and tax_amount >= 0`),
    check("invoice_lines_treatment_ck", sql`tax_treatment in ('taxable','exempt','nil','non_gst')`),
  ],
);

export const invoiceTaxLines = pgTable(
  "invoice_tax_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    taxName: text("tax_name").notNull(),
    taxTreatment: text("tax_treatment").notNull().default("taxable"),
    ratePercent: pct("rate_percent").notNull().default("0"),
    taxableBasis: money("taxable_basis").notNull().default("0"),
    cgst: money("cgst").notNull().default("0"),
    sgst: money("sgst").notNull().default("0"),
    igst: money("igst").notNull().default("0"),
    total: money("total").notNull().default("0"),
  },
  (t) => [index("invoice_tax_lines_invoice_idx").on(t.invoiceId)],
);

/* ------------------------------------------------------- credit/debit notes */

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    shiftId: uuid("shift_id").references(() => shifts.id),
    type: text("type").notNull(),
    direction: text("direction").notNull(),
    method: text("method").notNull(),
    amount: money("amount").notNull(),
    currency: text("currency").notNull().default("INR"),
    status: text("status").notNull().default("confirmed"),
    confirmationSource: text("confirmation_source").notNull().default("manual"),
    reference: text("reference"),
    customerId: uuid("customer_id").references(() => customers.id),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    tenderedAmount: money("tendered_amount"),
    changeAmount: money("change_amount"),
    receivedAt: ts("received_at").notNull().defaultNow(),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => users.id),
    note: text("note"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("payments_tenant_received_idx").on(t.tenantId, t.receivedAt),
    index("payments_tenant_shift_idx").on(t.tenantId, t.shiftId),
    check(
      "payments_type_ck",
      sql`type in ('customer_receipt','supplier_payment','refund')`,
    ),
    check("payments_direction_ck", sql`direction in ('in','out')`),
    check("payments_method_ck", sql`method in ('cash','upi','card','bank')`),
    check("payments_status_ck", sql`status in ('confirmed','pending','failed','cancelled')`),
    check("payments_confirm_ck", sql`confirmation_source in ('manual','gateway')`),
    check("payments_amount_ck", sql`amount > 0`),
  ],
);

export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    amount: money("amount").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("payment_allocations_uq").on(t.paymentId, t.invoiceId),
    index("payment_allocations_invoice_idx").on(t.invoiceId),
    check("payment_allocations_amount_ck", sql`amount > 0`),
  ],
);

export const creditNotes = pgTable(
  "credit_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    number: text("number").notNull(),
    noteDate: date("note_date").notNull(),
    fiscalYear: text("fiscal_year").notNull(),
    reason: text("reason").notNull(),
    subtotal: money("subtotal").notNull().default("0"),
    taxableTotal: money("taxable_total").notNull().default("0"),
    taxTotal: money("tax_total").notNull().default("0"),
    grandTotal: money("grand_total").notNull().default("0"),
    cogsReversed: money("cogs_reversed").notNull().default("0"),
    refundAmount: money("refund_amount").notNull().default("0"),
    refundMethod: text("refund_method").notNull().default("none"),
    refundPaymentId: uuid("refund_payment_id").references(() => payments.id),
    issuedAt: ts("issued_at").notNull().defaultNow(),
    issuedBy: uuid("issued_by")
      .notNull()
      .references(() => users.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("credit_notes_number_uq").on(t.tenantId, t.number),
    index("credit_notes_invoice_idx").on(t.tenantId, t.invoiceId),
    check("credit_notes_refund_method_ck", sql`refund_method in ('none','cash','bank')`),
    check("credit_notes_totals_ck", sql`grand_total >= 0 and tax_total >= 0 and refund_amount >= 0`),
  ],
);

export const creditNoteLines = pgTable(
  "credit_note_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    creditNoteId: uuid("credit_note_id")
      .notNull()
      .references(() => creditNotes.id, { onDelete: "restrict" }),
    invoiceLineId: uuid("invoice_line_id")
      .notNull()
      .references(() => invoiceLines.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    itemName: text("item_name").notNull(),
    sku: text("sku").notNull(),
    hsnSac: text("hsn_sac"),
    unitCode: text("unit_code").notNull(),
    quantity: qtyCol("quantity").notNull(),
    unitPrice: money("unit_price").notNull(),
    grossAmount: money("gross_amount").notNull(),
    discountReversed: money("discount_reversed").notNull().default("0"),
    taxableAmount: money("taxable_amount").notNull(),
    taxTreatment: text("tax_treatment").notNull().default("taxable"),
    taxName: text("tax_name").notNull(),
    taxRate: pct("tax_rate").notNull().default("0"),
    cgst: money("cgst").notNull().default("0"),
    sgst: money("sgst").notNull().default("0"),
    igst: money("igst").notNull().default("0"),
    taxAmount: money("tax_amount").notNull().default("0"),
    lineTotal: money("line_total").notNull(),
    unitCost: money("unit_cost").notNull().default("0"),
    costTotal: money("cost_total").notNull().default("0"),
    disposition: text("disposition").notNull().default("restock"),
    restock: boolean("restock").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("credit_note_lines_cn_idx").on(t.creditNoteId),
    index("credit_note_lines_invline_idx").on(t.invoiceLineId),
    check("credit_note_lines_qty_ck", sql`quantity > 0`),
    check(
      "credit_note_lines_disp_ck",
      sql`disposition in ('restock','quarantine','damaged','not_returned')`,
    ),
  ],
);

/* ------------------------------------------------------------------ purchase */

export const goodsReceipts = pgTable(
  "goods_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    number: text("number").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
    subtotal: money("subtotal").notNull().default("0"),
    note: text("note"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("goods_receipts_number_uq").on(t.tenantId, t.number),
    index("goods_receipts_tenant_idx").on(t.tenantId, t.receivedAt),
    check("goods_receipts_subtotal_ck", sql`subtotal >= 0`),
  ],
);

export const goodsReceiptLines = pgTable(
  "goods_receipt_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => goodsReceipts.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: qtyCol("quantity").notNull(),
    unitCost: money("unit_cost").notNull(),
    lineTotal: money("line_total").notNull(),
  },
  (t) => [
    index("goods_receipt_lines_receipt_idx").on(t.receiptId),
    check("goods_receipt_lines_qty_ck", sql`quantity > 0`),
    check("goods_receipt_lines_cost_ck", sql`unit_cost >= 0`),
  ],
);

export const purchaseBills = pgTable(
  "purchase_bills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => goodsReceipts.id, { onDelete: "restrict" }),
    number: text("number").notNull(),
    supplierInvoiceNo: text("supplier_invoice_no").notNull(),
    supplierInvoiceDate: date("supplier_invoice_date").notNull(),
    dueDate: date("due_date"),
    fiscalYear: text("fiscal_year").notNull(),
    supplyType: text("supply_type").notNull().default("none"),
    subtotal: money("subtotal").notNull().default("0"),
    taxTotal: money("tax_total").notNull().default("0"),
    grandTotal: money("grand_total").notNull().default("0"),
    issuedAt: ts("issued_at").notNull().defaultNow(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("purchase_bills_number_uq").on(t.tenantId, t.number),
    uniqueIndex("purchase_bills_receipt_uq").on(t.tenantId, t.receiptId),
    uniqueIndex("purchase_bills_supplier_invoice_uq").on(
      t.tenantId,
      t.supplierId,
      t.supplierInvoiceNo,
    ),
    index("purchase_bills_supplier_idx").on(t.tenantId, t.supplierId),
    check("purchase_bills_totals_ck", sql`subtotal >= 0 and tax_total >= 0 and grand_total >= 0`),
  ],
);

export const purchaseBillLines = pgTable(
  "purchase_bill_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    billId: uuid("bill_id")
      .notNull()
      .references(() => purchaseBills.id, { onDelete: "restrict" }),
    receiptLineId: uuid("receipt_line_id")
      .notNull()
      .references(() => goodsReceiptLines.id),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: qtyCol("quantity").notNull(),
    unitCost: money("unit_cost").notNull(),
    lineTotal: money("line_total").notNull(),
    taxName: text("tax_name").notNull().default("GST"),
    taxRate: pct("tax_rate").notNull().default("0"),
    cgst: money("cgst").notNull().default("0"),
    sgst: money("sgst").notNull().default("0"),
    igst: money("igst").notNull().default("0"),
    taxAmount: money("tax_amount").notNull().default("0"),
  },
  (t) => [index("purchase_bill_lines_bill_idx").on(t.billId)],
);

export const billAllocations = pgTable(
  "bill_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    billId: uuid("bill_id")
      .notNull()
      .references(() => purchaseBills.id, { onDelete: "restrict" }),
    amount: money("amount").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bill_allocations_uq").on(t.paymentId, t.billId),
    index("bill_allocations_bill_idx").on(t.billId),
    check("bill_allocations_amount_ck", sql`amount > 0`),
  ],
);

/* --------------------------------------------------------------------- stock */

export const stockBalances = pgTable(
  "stock_balances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: qtyCol("quantity").notNull().default("0"),
    reserved: qtyCol("reserved").notNull().default("0"),
    avgCost: money("avg_cost").notNull().default("0"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("stock_balances_uq").on(t.tenantId, t.branchId, t.variantId),
    index("stock_balances_tenant_variant_idx").on(t.tenantId, t.variantId),
    check("stock_balances_reserved_ck", sql`reserved >= 0`),
  ],
);

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    movementType: text("movement_type").notNull(),
    quantity: qtyCol("quantity").notNull(),
    unitCost: money("unit_cost").notNull().default("0"),
    value: money("value").notNull().default("0"),
    sourceType: text("source_type").notNull(),
    sourceId: uuid("source_id"),
    sourceLineId: uuid("source_line_id"),
    effectKey: text("effect_key").notNull(),
    reference: text("reference"),
    createdAt: ts("created_at").notNull().defaultNow(),
    createdBy: uuid("created_by").references(() => users.id),
  },
  (t) => [
    uniqueIndex("stock_movements_effect_uq").on(t.tenantId, t.effectKey),
    index("stock_movements_tenant_variant_idx").on(t.tenantId, t.variantId, t.createdAt),
    check(
      "stock_movements_type_ck",
      sql`movement_type in ('opening','adjustment_in','adjustment_out','purchase_receipt','sale','sale_return')`,
    ),
    check("stock_movements_qty_nonzero_ck", sql`quantity <> 0`),
  ],
);

/* ------------------------------------------------------------- double entry */

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    normalSide: text("normal_side").notNull(),
    systemCode: text("system_code"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("accounts_tenant_code_uq").on(t.tenantId, t.code),
    uniqueIndex("accounts_tenant_system_uq").on(t.tenantId, t.systemCode),
    check("accounts_type_ck", sql`type in ('asset','liability','equity','revenue','expense')`),
    check("accounts_normal_ck", sql`normal_side in ('debit','credit')`),
  ],
);

export const fiscalPeriods = pgTable(
  "fiscal_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    name: text("name").notNull(),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on").notNull(),
    status: text("status").notNull().default("open"),
    closedAt: ts("closed_at"),
    closedBy: uuid("closed_by").references(() => users.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("fiscal_periods_tenant_start_uq").on(t.tenantId, t.startsOn),
    index("fiscal_periods_tenant_idx").on(t.tenantId, t.startsOn),
    check("fiscal_periods_status_ck", sql`status in ('open','closed')`),
    check("fiscal_periods_range_ck", sql`ends_on >= starts_on`),
  ],
);

export const journals = pgTable(
  "journals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id),
    periodId: uuid("period_id")
      .notNull()
      .references(() => fiscalPeriods.id),
    entryDate: date("entry_date").notNull(),
    sourceType: text("source_type").notNull(),
    sourceId: uuid("source_id"),
    effectKey: text("effect_key").notNull(),
    memo: text("memo"),
    reversalOf: uuid("reversal_of").references((): AnyPgColumn => journals.id),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("journals_effect_uq").on(t.tenantId, t.effectKey),
    index("journals_tenant_date_idx").on(t.tenantId, t.entryDate),
    index("journals_tenant_period_idx").on(t.tenantId, t.periodId),
  ],
);

export const journalLines = pgTable(
  "journal_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    journalId: uuid("journal_id")
      .notNull()
      .references(() => journals.id, { onDelete: "restrict" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    debit: money("debit").notNull().default("0"),
    credit: money("credit").notNull().default("0"),
    customerId: uuid("customer_id").references(() => customers.id),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    description: text("description"),
  },
  (t) => [
    index("journal_lines_journal_idx").on(t.journalId),
    index("journal_lines_account_idx").on(t.tenantId, t.accountId),
    check("journal_lines_amounts_ck", sql`debit >= 0 and credit >= 0`),
    check(
      "journal_lines_one_side_ck",
      sql`(debit > 0 and credit = 0) or (credit > 0 and debit = 0)`,
    ),
  ],
);

/* ----------------------------------------------------- ops / integrity / audit */

export const idempotencyRequests = pgTable(
  "idempotency_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    statusCode: integer("status_code").notNull(),
    responseBody: jsonb("response_body").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("idempotency_requests_uq").on(t.tenantId, t.scope, t.key),
    index("idempotency_requests_created_idx").on(t.createdAt),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").references(() => tenants.id),
    branchId: uuid("branch_id"),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    actorName: text("actor_name").notNull(),
    actorType: text("actor_type").notNull().default("user"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    summary: text("summary").notNull(),
    metadata: jsonb("metadata"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("audit_events_tenant_created_idx").on(t.tenantId, t.createdAt),
    index("audit_events_entity_idx").on(t.tenantId, t.entityType, t.entityId),
    check("audit_events_actor_ck", sql`actor_type in ('user','system','platform')`),
  ],
);

export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").references(() => tenants.id),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull(),
    attempts: integer("attempts").notNull().default(0),
    processedAt: ts("processed_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("outbox_events_pending_idx").on(t.processedAt, t.createdAt),
    index("outbox_events_tenant_idx").on(t.tenantId, t.createdAt),
  ],
);

export type User = typeof users.$inferSelect;
export type Tenant = typeof tenants.$inferSelect;
export type Branch = typeof branches.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type InvoiceLine = typeof invoiceLines.$inferSelect;
export type Variant = typeof variants.$inferSelect;
export type Item = typeof items.$inferSelect;
