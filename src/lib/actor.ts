/** Pure actor shape shared by services, pages and the seed script. No Next.js imports. */

export type Actor = {
  userId: string;
  userName: string;
  userEmail: string;
  isPlatformAdmin: boolean;
  actorType: "user" | "platform" | "system";

  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  legalName: string | null;
  tenantStatus: string;
  currency: string;
  country: string;
  timezone: string;
  locale: string;
  gstin: string | null;
  stateCode: string;
  pricesIncludeTax: boolean;
  invoiceRounding: "none" | "nearest";
  invoiceSeries: string;
  discountApprovalPercent: string;
  fiscalYearStartMonth: number;
  planCode: string;
  template: string;

  roleCode: string;
  roleName: string;
  permissions: string[];
  modules: string[];

  branchId: string;
  branchName: string;
  branchStateCode: string;
  branchTimezone: string;
  businessDate: string;
  /** Short format label used on documents, e.g. INV/2025-26/000001. */
};

export function can(actor: Pick<Actor, "permissions">, permission: string): boolean {
  return actor.permissions.includes(permission);
}

export function isRegistered(actor: Pick<Actor, "gstin">): boolean {
  return Boolean(actor.gstin && actor.gstin.length === 15);
}
