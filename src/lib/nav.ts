import type { Actor } from "@/lib/actor";
import { can } from "@/lib/actor";

export type NavItem = { href: string; label: string; icon: string; keywords?: string };
export type NavGroup = { label: string; items: NavItem[] };

/** Navigation is built strictly from modules + permissions, so unentitled pages are never advertised. */
export function navFor(actor: Actor, slug: string): NavGroup[] {
  const base = `/app/${slug}`;
  const groups: NavGroup[] = [
    {
      label: "Overview",
      items: [{ href: `${base}/dashboard`, label: "Dashboard", icon: "dashboard", keywords: "home overview summary kpi" }],
    },
  ];

  const sales: NavItem[] = [];
  if (actor.modules.includes("pos") && (can(actor, "sales.finalize") || can(actor, "sales.quote"))) {
    sales.push({ href: `${base}/pos`, label: "Counter billing", icon: "store", keywords: "pos sell checkout register shift barcode" });
  }
  if (actor.modules.includes("invoices") && (can(actor, "invoices.read") || can(actor, "sales.read"))) {
    sales.push({ href: `${base}/invoices`, label: "Invoices & notes", icon: "receipt", keywords: "bills credit notes returns gst tax invoice" });
  }
  if (can(actor, "customers.read")) {
    sales.push({ href: `${base}/customers`, label: "Customers", icon: "users", keywords: "clients buyers dues credit" });
  }
  if (sales.length) groups.push({ label: "Sales", items: sales });

  const stock: NavItem[] = [];
  if (can(actor, "catalog.read")) {
    stock.push({ href: `${base}/catalog`, label: "Products & services", icon: "boxes", keywords: "items catalogue sku price barcode" });
  }
  if (actor.modules.includes("inventory") && can(actor, "inventory.read")) {
    stock.push({ href: `${base}/inventory`, label: "Inventory", icon: "layers", keywords: "stock adjustments movements reorder" });
  }
  if (stock.length) groups.push({ label: "Products & Stock", items: stock });

  if (actor.modules.includes("purchases") && can(actor, "purchases.read")) {
    groups.push({
      label: "Purchases",
      items: [
        { href: `${base}/purchases`, label: "Suppliers & bills", icon: "truck", keywords: "goods receipts grn vendor purchase bill" },
      ],
    });
  }

  const money: NavItem[] = [];
  if (can(actor, "payments.read")) {
    money.push({ href: `${base}/payments`, label: "Payments", icon: "wallet", keywords: "receipts refunds collections dues" });
  }
  if (actor.modules.includes("finance") && can(actor, "finance.read")) {
    money.push({ href: `${base}/finance`, label: "Accounting", icon: "bank", keywords: "books journals trial balance profit loss periods" });
  }
  if (can(actor, "reports.read")) {
    money.push({ href: `${base}/reports`, label: "Reports", icon: "chart", keywords: "gst ageing margin sales summary export" });
  }
  if (money.length) groups.push({ label: "Money", items: money });

  if (can(actor, "settings.write") || can(actor, "settings.modules.write") || can(actor, "settings.staff.manage")) {
    groups.push({
      label: "Business",
      items: [
        { href: `${base}/settings`, label: "Settings", icon: "settings", keywords: "appearance theme modules branches registers staff tax gstin" },
      ],
    });
  }

  return groups;
}
