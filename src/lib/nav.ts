import type { Actor } from "@/lib/actor";
import { can } from "@/lib/actor";

export type NavItem = { href: string; label: string; icon: string };
export type NavGroup = { label: string; items: NavItem[] };

/** Navigation is built from modules + permissions, so unentitled pages are never advertised. */
export function navFor(actor: Actor, slug: string): NavGroup[] {
  const base = `/app/${slug}`;
  const groups: NavGroup[] = [
    { label: "Overview", items: [{ href: `${base}/dashboard`, label: "Dashboard", icon: "dashboard" }] },
  ];

  const sales: NavItem[] = [];
  if (actor.modules.includes("pos") && (can(actor, "sales.finalize") || can(actor, "sales.quote"))) {
    sales.push({ href: `${base}/pos`, label: "Counter billing", icon: "store" });
  }
  if (actor.modules.includes("invoices") && (can(actor, "invoices.read") || can(actor, "sales.read"))) {
    sales.push({ href: `${base}/invoices`, label: "Invoices & notes", icon: "receipt" });
  }
  if (can(actor, "customers.read")) {
    sales.push({ href: `${base}/customers`, label: "Customers", icon: "users" });
  }
  if (sales.length) groups.push({ label: "Sales", items: sales });

  const catalog: NavItem[] = [];
  if (can(actor, "catalog.read")) {
    catalog.push({ href: `${base}/catalog`, label: "Products & services", icon: "boxes" });
  }
  if (actor.modules.includes("inventory") && can(actor, "inventory.read")) {
    catalog.push({ href: `${base}/inventory`, label: "Inventory", icon: "layers" });
  }
  if (catalog.length) groups.push({ label: "Products & Stock", items: catalog });

  const purchases: NavItem[] = [];
  if (actor.modules.includes("purchases") && can(actor, "purchases.read")) {
    purchases.push({ href: `${base}/purchases`, label: "Purchases & suppliers", icon: "truck" });
  }
  if (purchases.length) groups.push({ label: "Purchases", items: purchases });

  const money: NavItem[] = [];
  if (can(actor, "payments.read")) {
    money.push({ href: `${base}/payments`, label: "Payments", icon: "wallet" });
  }
  if (actor.modules.includes("finance") && can(actor, "finance.read")) {
    money.push({ href: `${base}/finance`, label: "Accounting", icon: "bank" });
  }
  if (can(actor, "reports.read")) {
    money.push({ href: `${base}/reports`, label: "Reports", icon: "chart" });
  }
  if (money.length) groups.push({ label: "Money", items: money });

  const business: NavItem[] = [];
  if (can(actor, "settings.write") || can(actor, "settings.modules.write") || can(actor, "settings.staff.manage")) {
    business.push({ href: `${base}/settings`, label: "Settings", icon: "settings" });
  }
  if (can(actor, "settings.modules.write")) {
    business.push({ href: `${base}/settings?tab=modules`, label: "Modules", icon: "sliders" });
  }
  if (business.length) groups.push({ label: "Business", items: business });

  return groups;
}

export function quickCreateFor(actor: Actor, slug: string): NavItem[] {
  const base = `/app/${slug}`;
  const items: NavItem[] = [];
  if (actor.modules.includes("pos") && can(actor, "sales.finalize")) {
    items.push({ href: `${base}/pos`, label: "New counter sale", icon: "store" });
  }
  if (actor.modules.includes("invoices") && can(actor, "sales.draft.create")) {
    items.push({ href: `${base}/invoices/new`, label: "New invoice draft", icon: "receipt" });
  }
  if (can(actor, "catalog.write")) {
    items.push({ href: `${base}/catalog/new`, label: "New product or service", icon: "boxes" });
  }
  if (can(actor, "customers.write")) {
    items.push({ href: `${base}/customers`, label: "Add customer", icon: "users" });
  }
  if (actor.modules.includes("purchases") && can(actor, "purchases.write")) {
    items.push({ href: `${base}/purchases`, label: "Receive goods / bill", icon: "truck" });
  }
  if (can(actor, "payments.record") && actor.modules.includes("invoices")) {
    items.push({ href: `${base}/payments`, label: "Record payment", icon: "wallet" });
  }
  return items;
}
