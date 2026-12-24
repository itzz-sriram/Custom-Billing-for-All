/** Module registry, plan metadata, permission catalog and role templates. Pure data. */

export const MODULE_CODES = ["pos", "invoices", "inventory", "purchases", "finance", "reports"] as const;
export type ModuleCode = (typeof MODULE_CODES)[number];

export const MODULES: Record<
  ModuleCode,
  { name: string; blurb: string; requires: ModuleCode[]; core?: boolean; group: "sell" | "stock" | "money" }
> = {
  invoices: {
    name: "Invoicing & receipts",
    blurb: "GST tax invoices, bills of supply, credit notes and printable receipts.",
    requires: [],
    core: true,
    group: "money",
  },
  pos: {
    name: "Counter POS",
    blurb: "Touch-friendly counter billing with shifts, tenders and held carts.",
    requires: ["invoices"],
    group: "sell",
  },
  inventory: {
    name: "Stock ledger",
    blurb: "On-hand, reserved and available stock driven by an immutable movement ledger.",
    requires: ["invoices"],
    group: "stock",
  },
  purchases: {
    name: "Purchases & suppliers",
    blurb: "Goods receipts, supplier bills, input tax and payables.",
    requires: ["inventory"],
    group: "stock",
  },
  finance: {
    name: "Accounting & books",
    blurb: "Double-entry journals, trial balance, profit & loss and period locks.",
    requires: ["invoices"],
    group: "money",
  },
  reports: {
    name: "Reports",
    blurb: "Sales, collections, tax, stock valuation and receivables ageing.",
    requires: [],
    core: true,
    group: "money",
  },
};

export type TemplateCode = "retail" | "food_service" | "services" | "wholesale";

export const TEMPLATES: Record<
  TemplateCode,
  { name: string; blurb: string; modules: ModuleCode[]; industryLabel: string; examples: string }
> = {
  retail: {
    name: "Retail & supermarket",
    blurb: "Barcode counter, stock on every sale and supplier bills.",
    modules: ["pos", "invoices", "inventory", "purchases", "finance", "reports"],
    industryLabel: "Retail",
    examples: "Kirana, supermarket, electronics, pharmacy counter*",
  },
  food_service: {
    name: "Food service",
    blurb: "Fast counter billing for menu items without stock tracking.",
    modules: ["pos", "invoices", "finance", "reports"],
    industryLabel: "Food service",
    examples: "Cafe, bakery, tiffin centre, cloud kitchen counter",
  },
  services: {
    name: "Services & freelancers",
    blurb: "Service catalogue, credit invoices, dues and books.",
    modules: ["pos", "invoices", "finance", "reports"],
    industryLabel: "Services",
    examples: "Salon, consultancy, agency, repair shop, classes",
  },
  wholesale: {
    name: "Wholesale & distribution",
    blurb: "Customer credit limits, stock and purchase-to-pay.",
    modules: ["invoices", "inventory", "purchases", "finance", "reports"],
    industryLabel: "Wholesale",
    examples: "Distributor, hardware, provision wholesaler",
  },
};

export const PLAN_CODES = ["starter", "growth"] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const PLANS: Record<
  PlanCode,
  {
    name: string;
    priceMonthly: number | null;
    currency: string;
    priceNote: string;
    limits: { branches: number; registersPerBranch: number; staff: number };
    blurb: string;
  }
> = {
  starter: {
    name: "Starter pilot",
    priceMonthly: 0,
    currency: "INR",
    priceNote: "Free during pilot",
    limits: { branches: 2, registersPerBranch: 2, staff: 5 },
    blurb: "One counter or a small shop. Core billing, stock ledger and books.",
  },
  growth: {
    name: "Growth",
    priceMonthly: 999,
    currency: "INR",
    priceNote: "₹999 / month when billing goes live",
    limits: { branches: 10, registersPerBranch: 10, staff: 100 },
    blurb: "More counters, branches and staff. Subscription billing is not wired in this release.",
  },
};

export const ALL_PERMISSIONS = [
  "sales.quote",
  "sales.finalize",
  "sales.read",
  "sales.draft.create",
  "sales.discount.override",
  "sales.credit.approve",
  "invoices.read",
  "returns.create",
  "refunds.approve",
  "payments.record",
  "payments.read",
  "catalog.read",
  "catalog.write",
  "catalog.archive",
  "catalog.cost.read",
  "customers.read",
  "customers.write",
  "suppliers.read",
  "suppliers.write",
  "purchases.read",
  "purchases.write",
  "purchases.pay",
  "inventory.read",
  "inventory.adjust",
  "finance.read",
  "finance.journal.read",
  "finance.period.close",
  "reports.read",
  "audit.read",
  "tenant.export",
  "settings.write",
  "settings.modules.write",
  "settings.staff.manage",
] as const;
export type Permission = (typeof ALL_PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  "sales.quote": "Price a basket",
  "sales.finalize": "Finalise a sale",
  "sales.read": "View sales",
  "sales.draft.create": "Create invoice drafts",
  "sales.discount.override": "Approve discounts above threshold",
  "sales.credit.approve": "Approve credit sales",
  "invoices.read": "View invoices & credit notes",
  "returns.create": "Create returns / credit notes",
  "refunds.approve": "Approve & record refunds",
  "payments.record": "Record payments",
  "payments.read": "View payments",
  "catalog.read": "View catalogue",
  "catalog.write": "Create & edit catalogue",
  "catalog.archive": "Archive catalogue records",
  "catalog.cost.read": "See cost & margin",
  "customers.read": "View customers",
  "customers.write": "Create & edit customers",
  "suppliers.read": "View suppliers",
  "suppliers.write": "Create & edit suppliers",
  "purchases.read": "View purchases",
  "purchases.write": "Create goods receipts & bills",
  "purchases.pay": "Pay suppliers",
  "inventory.read": "View stock",
  "inventory.adjust": "Adjust stock",
  "finance.read": "View books & statements",
  "finance.journal.read": "View journals",
  "finance.period.close": "Close & reopen periods",
  "reports.read": "View reports",
  "audit.read": "View audit trail",
  "tenant.export": "Export business data",
  "settings.write": "Edit business settings",
  "settings.modules.write": "Enable or disable modules",
  "settings.staff.manage": "Manage staff & roles",
};

const READ_ONLY: Permission[] = [
  "sales.read",
  "invoices.read",
  "payments.read",
  "catalog.read",
  "catalog.cost.read",
  "customers.read",
  "suppliers.read",
  "purchases.read",
  "inventory.read",
  "finance.read",
  "finance.journal.read",
  "reports.read",
  "audit.read",
];

const CASHIER: Permission[] = [
  "sales.quote",
  "sales.finalize",
  "sales.read",
  "sales.draft.create",
  "invoices.read",
  "payments.record",
  "payments.read",
  "catalog.read",
  "customers.read",
  "customers.write",
  "returns.create",
  "reports.read",
];

const MANAGER: Permission[] = [
  "sales.quote",
  "sales.finalize",
  "sales.read",
  "sales.draft.create",
  "sales.discount.override",
  "sales.credit.approve",
  "invoices.read",
  "returns.create",
  "refunds.approve",
  "payments.record",
  "payments.read",
  "catalog.read",
  "catalog.write",
  "catalog.archive",
  "catalog.cost.read",
  "customers.read",
  "customers.write",
  "suppliers.read",
  "suppliers.write",
  "purchases.read",
  "purchases.write",
  "purchases.pay",
  "inventory.read",
  "inventory.adjust",
  "finance.read",
  "finance.journal.read",
  "reports.read",
  "audit.read",
  "tenant.export",
  "settings.write",
  "settings.modules.write",
  "settings.staff.manage",
];

export type RoleCode =
  | "owner"
  | "manager"
  | "cashier"
  | "inventory"
  | "purchasing"
  | "accountant"
  | "sales"
  | "auditor"
  | "kitchen";

export const ROLE_TEMPLATES: Record<RoleCode, { name: string; blurb: string; permissions: Permission[] }> = {
  owner: {
    name: "Owner / admin",
    blurb: "Full control of the business, books and settings.",
    permissions: [...ALL_PERMISSIONS],
  },
  manager: {
    name: "Manager",
    blurb: "Runs the branch: approvals, refunds, catalogue, stock and reports.",
    permissions: MANAGER,
  },
  cashier: {
    name: "Cashier",
    blurb: "Billing, own shift and payments. No cost, margin, refunds or credit approval.",
    permissions: CASHIER,
  },
  inventory: {
    name: "Inventory staff",
    blurb: "Receives stock, adjusts with reasons and maintains the catalogue.",
    permissions: [
      "catalog.read",
      "catalog.write",
      "catalog.archive",
      "catalog.cost.read",
      "inventory.read",
      "inventory.adjust",
      "purchases.read",
      "purchases.write",
      "suppliers.read",
      "reports.read",
    ],
  },
  purchasing: {
    name: "Purchasing",
    blurb: "Suppliers, goods receipts, supplier bills and supplier payments.",
    permissions: [
      "catalog.read",
      "catalog.cost.read",
      "inventory.read",
      "suppliers.read",
      "suppliers.write",
      "purchases.read",
      "purchases.write",
      "purchases.pay",
      "reports.read",
    ],
  },
  accountant: {
    name: "Accountant",
    blurb: "Books, period close, refunds, reconciliation, exports and reports.",
    permissions: [
      "finance.read",
      "finance.journal.read",
      "finance.period.close",
      "invoices.read",
      "returns.create",
      "refunds.approve",
      "payments.record",
      "payments.read",
      "reports.read",
      "audit.read",
      "tenant.export",
      "catalog.read",
      "catalog.cost.read",
      "inventory.read",
      "purchases.read",
      "suppliers.read",
      "customers.read",
      "sales.read",
    ],
  },
  sales: {
    name: "Sales staff",
    blurb: "Quotes, draft invoices and permitted customers.",
    permissions: ["sales.quote", "sales.read", "sales.draft.create", "invoices.read", "customers.read", "customers.write", "catalog.read"],
  },
  auditor: {
    name: "Auditor",
    blurb: "Read-only access to history and books.",
    permissions: READ_ONLY,
  },
  kitchen: {
    name: "Kitchen",
    blurb: "Catalogue read only in this release (kitchen display is a later phase).",
    permissions: ["catalog.read"],
  },
};

export const ACTIVE_ROLE_TEMPLATES: RoleCode[] = [
  "owner",
  "manager",
  "cashier",
  "inventory",
  "purchasing",
  "accountant",
  "auditor",
];

export function templateFor(code: string): { name: string; blurb: string; modules: ModuleCode[]; industryLabel: string; examples: string } {
  return TEMPLATES[(code in TEMPLATES ? code : "retail") as TemplateCode];
}
