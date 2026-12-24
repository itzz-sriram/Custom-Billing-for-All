import type { Actor } from "@/lib/actor";
import { can } from "@/lib/actor";

export type NavItem = { href: string; label: string; icon: string };
export type NavGroup = { label: string; items: NavItem[] };

/** Navigation is built from modules + permissions, so unentitled pages are never advertised. */
export function navFor(actor: Actor, slug: string): NavGroup[] {
  const base = `/app/${slug}`;
  const groups: NavGroup[] = [{ label: "Overview", items: [{ href: `${base}/dashboard`, label: "Dashboard", icon: "dashboard" }] }];

  const sell: NavItem[] = [];
  if (actor.modules.includes("pos") && (can(actor, "sales.finalize") || can(actor, "sales.quote"))) {
    sell.push({ href: `${base}/pos`, label: "Counter POS", icon: "store" });
  }
  if (actor.modules.includes("invoices") && (can(actor, "invoices.read") || can(actor, "sales.read"))) {
    sell.push({ href: `${base}/invoices`, label: "Invoices & notes", icon: "receipt" });
  }
  if (can(actor, "customers.read")) sell.push({ href: `${base}/customers`, label: "Customers", icon: "users" });
  if (sell.length) groups.push({ label: "Sell", items: sell });

  const stock: NavItem[] = [];
  if (can(actor, "catalog.read")) stock.push({ href: `${base}/catalog`, label: "Catalogue", icon: "boxes" });
  if (actor.modules.includes("inventory") && can(actor, "inventory.read")) {
    stock.push({ href: `${base}/inventory`, label: "Inventory", icon: "layers" });
  }
  if (actor.modules.includes("purchases") && can(actor, "purchases.read")) {
    stock.push({ href: `${base}/purchases`, label: "Purchases", icon: "truck" });
  }
  if (stock.length) groups.push({ label: "Stock & supply", items: stock });

  const money: NavItem[] = [];
  if (can(actor, "payments.read")) money.push({ href: `${base}/payments`, label: "Payments", icon: "wallet" });
  if (actor.modules.includes("finance") && can(actor, "finance.read")) {
    money.push({ href: `${base}/finance`, label: "Books & periods", icon: "bank" });
  }
  if (can(actor, "reports.read")) money.push({ href: `${base}/reports`, label: "Reports", icon: "chart" });
  if (money.length) groups.push({ label: "Money", items: money });

  if (can(actor, "settings.write") || can(actor, "settings.modules.write") || can(actor, "settings.staff.manage")) {
    groups.push({
      label: "Business",
      items: [{ href: `${base}/settings`, label: "Settings", icon: "settings" }],
    });
  }
  return groups;
}
