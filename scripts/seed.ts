import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, pool } from "@/db";
import {
  invoiceLines,
  memberships,
  registers,
  roles,
  tenants,
  tenantModules,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/server/password";
import { createTenant, registerAccount, setTenantStatus } from "@/lib/services/tenancy";
import { createCustomer, createItem, createSupplier } from "@/lib/services/catalog";
import {
  calculateQuote,
  createDraftInvoice,
  createReturn,
  finalizeSale,
  openShift,
  type FinalizeSaleInput,
  type TenderInput,
} from "@/lib/services/sales";
import { adjustStock, createGoodsReceipt, createPurchaseBill } from "@/lib/services/purchases";
import { recordSupplierPayment } from "@/lib/services/payments";
import { loadServiceActor } from "@/lib/services/actors";
import { ensureIntegrity } from "./db-integrity";
import { fictionalGstin, validateGstin } from "@/lib/india";
import type { Actor } from "@/lib/actor";
import type { RequestLineInput } from "@/lib/services/catalog";

const DEMO_PASSWORD = "Demo@2025";

function log(step: string, detail?: unknown) {
  if (detail === undefined) console.log(`• ${step}`);
  else console.log(`• ${step}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

async function ensureUser(name: string, email: string): Promise<{ id: string; name: string; email: string }> {
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing[0]) return { id: existing[0].id, name: existing[0].name, email: existing[0].email };
  return registerAccount({ name, email, password: DEMO_PASSWORD });
}

async function addMember(tenantId: string, userId: string, roleCode: string) {
  const roleRows = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.tenantId, tenantId), eq(roles.code, roleCode)))
    .limit(1);
  if (!roleRows[0]) throw new Error(`Role ${roleCode} missing for tenant ${tenantId}`);
  await db
    .insert(memberships)
    .values({ tenantId, userId, roleId: roleRows[0].id })
    .onConflictDoNothing();
}

async function registerIdFor(actor: Actor): Promise<string> {
  const rows = await db
    .select({ id: registers.id })
    .from(registers)
    .where(and(eq(registers.tenantId, actor.tenantId), eq(registers.branchId, actor.branchId)))
    .limit(1);
  if (!rows[0]) throw new Error("No register for branch");
  return rows[0].id;
}

async function posSale(
  actor: Actor,
  registerId: string,
  input: {
    lines: RequestLineInput[];
    tenders: TenderInput[];
    customerId?: string | null;
    discount?: { kind: "percent" | "amount"; value: string; reason: string } | null;
    creditApproved?: boolean;
    notes?: string;
  },
) {
  const quote = await calculateQuote(actor, {
    lines: input.lines,
    discount: input.discount ?? null,
    customerId: input.customerId ?? null,
  });
  const payload: FinalizeSaleInput = {
    branchId: actor.branchId,
    registerId,
    customerId: input.customerId ?? null,
    lines: input.lines,
    discount: input.discount ?? null,
    tenders: input.tenders,
    creditApproved: input.creditApproved,
    notes: input.notes,
    quoteId: quote.quoteId,
    quoteHash: quote.quoteHash,
  };
  return finalizeSale(actor, payload, randomUUID());
}

async function main() {
  const existing = await db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(inArray(tenants.slug, ["demo-retail", "demo-foods"]));
  if (existing.length > 0) {
    console.log("Demo tenants already exist. Drop/reset the database and run seed again to rebuild demo data.");
    return;
  }

  await ensureIntegrity();
  log("Integrity triggers installed");

  // ---------------------------------------------------------------- platform admin
  const admin = await ensureUser("Platform admin", "admin@universalbilling.demo");
  await db.update(users).set({ isPlatformAdmin: true }).where(eq(users.id, admin.id));
  log("Platform admin ready", "admin@universalbilling.demo");

  // ================================================================ DEMO-RETAIL
  const retailOwnerUser = await ensureUser("Meena Aran", "owner@aranretail.demo");
  const retailCashierUser = await ensureUser("Karthik Raj", "cashier@aranretail.demo");
  const retailAccountantUser = await ensureUser("Shalini Iyer", "accountant@aranretail.demo");

  const retailGstin = fictionalGstin("33", "ABCDE1234F");
  if (!validateGstin(retailGstin).ok) throw new Error("Generated demo GSTIN failed validation");
  const retail = await createTenant(
    retailOwnerUser,
    {
      name: "Aran Retail & Provisions",
      legalName: "Aran Retail & Provisions",
      template: "retail",
      stateCode: "33",
      gstin: retailGstin,
      pricesIncludeTax: false,
      addressLine: "12, Anna Nagar Main Road",
      city: "Chennai",
      pincode: "600040",
      phone: "+91 44 4000 0000",
      email: "hello@aranretail.demo",
      branchName: "Anna Nagar Main",
      registerName: "Counter 1",
      slugHint: "demo-retail",
    },
    "seed-demo-retail-v1",
  );
  await addMember(retail.tenantId, retailCashierUser.id, "cashier");
  await addMember(retail.tenantId, retailAccountantUser.id, "accountant");
  log("Tenant DEMO-RETAIL created", { slug: retail.slug, gstin: retailGstin });

  const rOwner = await loadServiceActor(retail.tenantId, "owner@aranretail.demo");
  const rCashier = await loadServiceActor(retail.tenantId, "cashier@aranretail.demo");

  const taxRows = await db
    .select({ id: sql<string>`id::text`, name: sql<string>`name` })
    .from(sql`tax_classes`)
    .where(sql`tenant_id = ${retail.tenantId}`);
  const taxId = (name: string) => {
    const row = taxRows.find((t) => t.name === name);
    if (!row) throw new Error(`Tax class ${name} missing`);
    return row.id;
  };

  const rice = await createItem(rOwner, {
    type: "product", name: "Sona Masoori Rice", categoryName: "Staples", unitCode: "KG", sku: "RICE-SM-1",
    salePrice: "62.00", purchaseCost: "54.00", taxClassId: taxId("GST 5%"), trackStock: true,
    reorderLevel: "10", openingStockQty: "80", openingStockCost: "54.00",
  });
  const oil = await createItem(rOwner, {
    type: "product", name: "Cold Pressed Groundnut Oil 1L", categoryName: "Staples", unitCode: "PCS", sku: "GROUNDNUT-1L",
    salePrice: "285.00", purchaseCost: "242.00", taxClassId: taxId("GST 5%"), trackStock: true,
    reorderLevel: "6", openingStockQty: "24", openingStockCost: "242.00",
  });
  const dal = await createItem(rOwner, {
    type: "product", name: "Toor Dal", categoryName: "Staples", unitCode: "KG", sku: "DAL-TOOR-1",
    salePrice: "168.00", purchaseCost: "142.00", taxClassId: taxId("GST 5%"), trackStock: true,
    reorderLevel: "8", openingStockQty: "35", openingStockCost: "142.00",
  });
  const detergent = await createItem(rOwner, {
    type: "product", name: "Detergent Bar 250g", categoryName: "Household", unitCode: "PCS", sku: "DET-250",
    salePrice: "45.00", purchaseCost: "33.00", taxClassId: taxId("GST 18%"), trackStock: true,
    reorderLevel: "12", openingStockQty: "60", openingStockCost: "33.00", barcode: "8901234567897",
  });
  const biscuits = await createItem(rOwner, {
    type: "product", name: "Chocolate Biscuits 100g", categoryName: "Snacks", unitCode: "PCS", sku: "BISC-100",
    salePrice: "30.00", purchaseCost: "22.00", taxClassId: taxId("GST 18%"), trackStock: true,
    reorderLevel: "12", openingStockQty: "48", openingStockCost: "22.00",
  });
  const shampoo = await createItem(rOwner, {
    type: "product", name: "Herbal Shampoo 340ml", categoryName: "Personal care", unitCode: "PCS", sku: "SHAMP-340",
    salePrice: "349.00", purchaseCost: "268.00", taxClassId: taxId("GST 18%"), trackStock: true,
    reorderLevel: "4", openingStockQty: "12", openingStockCost: "268.00",
  });
  const salt = await createItem(rOwner, {
    type: "product", name: "Iodised Salt 1kg", categoryName: "Staples", unitCode: "PCS", sku: "ITEM-001",
    salePrice: "28.00", purchaseCost: "22.00", taxClassId: taxId("GST 5%"), trackStock: true,
    reorderLevel: "10", openingStockQty: "30", openingStockCost: "22.00",
  });
  const delivery = await createItem(rOwner, {
    type: "service", name: "Home Delivery", categoryName: "Services", unitCode: "PCS", sku: "SVC-DELIVERY",
    salePrice: "40.00", purchaseCost: "25.00", taxClassId: taxId("GST 18%"), trackStock: false,
  });
  log("Retail catalogue created", "8 items, weighted-average opening stock");

  const vivek = await createCustomer(rOwner, {
    name: "Vivek Traders", phone: "+91 90000 10001", gstin: fictionalGstin("33", "VWXYZ5678K"),
    creditLimit: "25000.00", creditDays: 30, billingAddress: "44, NSC Bose Road, Chennai 600001",
  });
  const anita = await createCustomer(rOwner, { name: "Anita Raman", phone: "+91 90000 10002", stateCode: "33" });
  const suresh = await createCustomer(rOwner, { name: "Suresh Kumar", phone: "+91 90000 10003", stateCode: "32" });
  const nilgiri = await createSupplier(rOwner, {
    name: "Nilgiri Wholesale Agencies", gstin: fictionalGstin("33", "NHGRI4321Q"), stateCode: "33", payableDays: 15,
  });
  void anita;
  log("Retail parties created", "3 customers, 1 supplier");

  const retailRegisterId = await registerIdFor(rCashier);
  const retailShift = await openShift(rCashier, { registerId: retailRegisterId, openingFloat: "2000.00" });
  log("Retail shift opened", retailShift.shiftId);

  // Sale A: walk-in, cash with change (2 × rice + delivery)
  const saleA = await posSale(rCashier, retailRegisterId, {
    lines: [
      { clientLineId: "a1", variantId: rice.variantId, quantity: "2" },
      { clientLineId: "a2", variantId: delivery.variantId, quantity: "1" },
    ],
    tenders: [{ method: "cash", amount: "200.00" }],
  });
  log("Sale A (cash + change)", { number: saleA.invoiceNumber, total: saleA.total, change: saleA.change, status: saleA.paymentStatus });

  // Sale B: walk-in, UPI paid in full (later partially returned with cash refund)
  const saleB = await posSale(rCashier, retailRegisterId, {
    lines: [
      { clientLineId: "b1", variantId: detergent.variantId, quantity: "1" },
      { clientLineId: "b2", variantId: biscuits.variantId, quantity: "1" },
    ],
    tenders: [{ method: "upi", amount: "88.50", reference: "UPI-DEMO-0001" }],
  });
  log("Sale B (UPI)", { number: saleB.invoiceNumber, total: saleB.total, status: saleB.paymentStatus });

  // Sale C: B2B credit with split tender (cash + UPI) and manager-approved balance
  const saleC = await posSale(rOwner, retailRegisterId, {
    customerId: vivek.id,
    lines: [
      { clientLineId: "c1", variantId: dal.variantId, quantity: "10" },
      { clientLineId: "c2", variantId: oil.variantId, quantity: "5" },
    ],
    tenders: [
      { method: "cash", amount: "500.00" },
      { method: "upi", amount: "600.00", reference: "UPI-DEMO-0002" },
    ],
    creditApproved: true,
    notes: "Monthly stock for Vivek Traders",
  });
  log("Sale C (split tender + approved credit)", {
    number: saleC.invoiceNumber, total: saleC.total, paid: saleC.paid, balance: saleC.balance, status: saleC.paymentStatus,
  });

  // Sale D: inter-state B2C (Kerala) → IGST
  const saleD = await posSale(rCashier, retailRegisterId, {
    customerId: suresh.id,
    lines: [{ clientLineId: "d1", variantId: shampoo.variantId, quantity: "2" }],
    tenders: [{ method: "upi", amount: "823.64", reference: "UPI-DEMO-0003" }],
  });
  log("Sale D (inter-state IGST)", { number: saleD.invoiceNumber, total: saleD.total, supplyType: saleD.supplyType });

  // Sale E: walk-in with a 12% staff-style discount? Cashier cannot exceed 10% → owner gives 10% with reason.
  const saleE = await posSale(rOwner, retailRegisterId, {
    lines: [
      { clientLineId: "e1", variantId: salt.variantId, quantity: "4" },
      { clientLineId: "e2", variantId: biscuits.variantId, quantity: "3" },
    ],
    discount: { kind: "percent", value: "10", reason: "Festival combo offer" },
    tenders: [{ method: "cash", amount: "300.00" }],
  });
  log("Sale E (10% discount with reason)", { number: saleE.invoiceNumber, total: saleE.total, change: saleE.change });

  // Return 1: B2B partial return, restocked, credited to the customer account (no refund)
  const saleCLines = await db
    .select({ id: invoiceLines.id, variantId: invoiceLines.variantId, sku: invoiceLines.sku })
    .from(invoiceLines)
    .where(and(eq(invoiceLines.tenantId, retail.tenantId), eq(invoiceLines.invoiceId, saleC.invoiceId)));
  const dalLine = saleCLines.find((l) => l.variantId === dal.variantId);
  if (!dalLine) throw new Error("Sale C dal line missing");
  const return1 = await createReturn(
    rOwner,
    saleC.invoiceId,
    {
      lines: [{ invoiceLineId: dalLine.id, quantity: "2", disposition: "restock" }],
      reason: "Outer packets damaged; customer returned 2 kg",
      refundMethod: "none",
    },
    randomUUID(),
  );
  log("Return 1 (B2B credit note, restocked)", {
    number: return1.creditNoteNumber, total: return1.grandTotal, invoiceBalanceAfter: return1.invoiceBalanceAfter,
  });

  // Return 2: walk-in cash refund with restock (requires a drawer shift)
  const saleBLines = await db
    .select({ id: invoiceLines.id, variantId: invoiceLines.variantId, sku: invoiceLines.sku })
    .from(invoiceLines)
    .where(and(eq(invoiceLines.tenantId, retail.tenantId), eq(invoiceLines.invoiceId, saleB.invoiceId)));
  const detergentLine = saleBLines.find((l) => l.variantId === detergent.variantId);
  if (!detergentLine) throw new Error("Sale B detergent line missing");
  const return2 = await createReturn(
    rOwner,
    saleB.invoiceId,
    {
      lines: [{ invoiceLineId: detergentLine.id, quantity: "1", disposition: "restock" }],
      reason: "Customer changed mind, bar unopened",
      refundMethod: "cash",
    },
    randomUUID(),
  );
  log("Return 2 (walk-in, cash refund)", { number: return2.creditNoteNumber, refund: return2.refundAmount, total: return2.grandTotal });

  // Draft credit invoice to show the draft → finalize workflow (left as a draft)
  const draft = await createDraftInvoice(rOwner, {
    customerId: vivek.id,
    lines: [
      { variantId: shampoo.variantId, quantity: "6" },
      { variantId: detergent.variantId, quantity: "12" },
    ],
    notes: "Draft for the next Vivek Traders delivery. Finalise after confirmation.",
  });
  log("Draft invoice prepared", draft.invoiceId);

  // Purchase: GRN → supplier bill → part payment
  const grn = await createGoodsReceipt(
    rOwner,
    {
      supplierId: nilgiri.id,
      lines: [
        { variantId: dal.variantId, quantity: "20", unitCost: "140.50" },
        { variantId: shampoo.variantId, quantity: "10", unitCost: "265.00" },
      ],
      note: "Monsoon stock replenishment",
    },
    randomUUID(),
  );
  log("Goods receipt posted", { number: grn.number, subtotal: grn.subtotal });
  const bill = await createPurchaseBill(
    rOwner,
    { receiptId: grn.receiptId, supplierInvoiceNo: "NWA/2451", supplierInvoiceDate: rOwner.businessDate },
    randomUUID(),
  );
  log("Supplier bill posted", { number: bill.number, subtotal: bill.subtotal, tax: bill.taxTotal, total: bill.grandTotal });
  const supplierPayment = await recordSupplierPayment(
    rOwner,
    { billId: bill.billId, amount: "1000.00", method: "bank", reference: "NEFT-DEMO-88421" },
    randomUUID(),
  );
  log("Supplier payment recorded (bank)", { paymentId: supplierPayment.paymentId, billBalanceAfter: supplierPayment.billBalanceAfter });

  // Stock write-off with reason
  const writeOff = await adjustStock(
    rOwner,
    { variantId: rice.variantId, direction: "out", quantity: "1", reason: "Damaged bags during handling" },
    randomUUID(),
  );
  log("Stock adjustment out (wastage)", { value: writeOff.value, quantityAfter: writeOff.quantityAfter });

  // ================================================================== DEMO-FOOD
  await (async () => {
    const foodOwnerUser = await ensureUser("Lakshmi Saravanan", "owner@kovaitiffin.demo");
    const foodCashierUser = await ensureUser("Arun Prakash", "cashier@kovaitiffin.demo");
    const foodGstin = fictionalGstin("33", "TIFFN1234C");
    const food = await createTenant(
      foodOwnerUser,
      {
        name: "Kovai Tiffin Kitchen",
        legalName: "Kovai Tiffin Kitchen",
        template: "food_service",
        stateCode: "33",
        gstin: foodGstin,
        pricesIncludeTax: true,
        addressLine: "8, Trichy Road",
        city: "Coimbatore",
        pincode: "641018",
        phone: "+91 422 400 0000",
        email: "hello@kovaitiffin.demo",
        branchName: "Trichy Road Tiffin Centre",
        registerName: "Counter 1",
        slugHint: "demo-foods",
      },
      "seed-demo-foods-v1",
    );
    await addMember(food.tenantId, foodCashierUser.id, "cashier");
    log("Tenant DEMO-FOOD created", { slug: food.slug, gstin: foodGstin });

    const fOwner = await loadServiceActor(food.tenantId, "owner@kovaitiffin.demo");
    const fCashier = await loadServiceActor(food.tenantId, "cashier@kovaitiffin.demo");
    const fTaxRows = await db
      .select({ id: sql<string>`id::text`, name: sql<string>`name` })
      .from(sql`tax_classes`)
      .where(sql`tenant_id = ${food.tenantId}`);
    const fTax = (name: string) => {
      const row = fTaxRows.find((t) => t.name === name);
      if (!row) throw new Error(`Food tax class ${name} missing`);
      return row.id;
    };

    const meals = await createItem(fOwner, {
      type: "product", name: "Veg Meals", categoryName: "Menu", unitCode: "PCS", sku: "FOOD-MEALS",
      salePrice: "120.00", purchaseCost: "70.00", taxClassId: fTax("GST 5%"), trackStock: false,
    });
    const coffee = await createItem(fOwner, {
      type: "product", name: "Filter Coffee", categoryName: "Beverages", unitCode: "PCS", sku: "ITEM-001",
      salePrice: "42.00", purchaseCost: "12.00", taxClassId: fTax("GST 5%"), trackStock: false,
    });
    const parotta = await createItem(fOwner, {
      type: "product", name: "Parotta (2 pcs)", categoryName: "Menu", unitCode: "PCS", sku: "FOOD-PAROTTA",
      salePrice: "63.00", purchaseCost: "22.00", taxClassId: fTax("GST 5%"), trackStock: false,
    });
    const water = await createItem(fOwner, {
      type: "product", name: "Packaged Drinking Water 1L", categoryName: "Beverages", unitCode: "PCS", sku: "WATER-1L",
      salePrice: "21.00", purchaseCost: "12.00", taxClassId: fTax("GST 18%"), trackStock: false,
    });
    const karthik = await createCustomer(fOwner, {
      name: "Karthik Subramanian", phone: "+91 90000 20001", stateCode: "33", creditLimit: "5000.00", creditDays: 15,
    });
    log("Food catalogue + customer created", "4 menu items (prices include GST)");

    const fRegisterId = await registerIdFor(fCashier);
    await openShift(fCashier, { registerId: fRegisterId, openingFloat: "1000.00" });

    const foodSaleA = await posSale(fCashier, fRegisterId, {
      lines: [
        { clientLineId: "f1", variantId: meals.variantId, quantity: "2" },
        { clientLineId: "f2", variantId: coffee.variantId, quantity: "2" },
        { clientLineId: "f3", variantId: parotta.variantId, quantity: "2" },
      ],
      tenders: [{ method: "cash", amount: "500.00" }],
    });
    log("Food sale A (inclusive prices, cash + change)", {
      number: foodSaleA.invoiceNumber, total: foodSaleA.total, change: foodSaleA.change,
    });

    // Credit approval sits with the owner: the cashier correctly cannot approve credit.
    const foodSaleB = await posSale(fOwner, fRegisterId, {
      customerId: karthik.id,
      lines: [
        { clientLineId: "g1", variantId: meals.variantId, quantity: "4" },
        { clientLineId: "g2", variantId: coffee.variantId, quantity: "4" },
        { clientLineId: "g3", variantId: water.variantId, quantity: "2" },
      ],
      tenders: [{ method: "upi", amount: "400.00", reference: "UPI-FOOD-0001" }],
      creditApproved: true,
    });
    log("Food sale B (inclusive + partial credit)", {
      number: foodSaleB.invoiceNumber, total: foodSaleB.total, balance: foodSaleB.balance, status: foodSaleB.paymentStatus,
    });

    // Guard: a legal-registration change request would be blocked? (not in seed) — leave books open.
  })();

  // A third demo tenant exercising plan/module limits is intentionally not seeded; module toggles
  // are covered by the verification script against a throwaway tenant.

  const summary = await db.execute(sql`
    select
      (select count(*)::int from tenants) as tenants,
      (select count(*)::int from invoices where status = 'issued') as issued_invoices,
      (select count(*)::int from credit_notes) as credit_notes,
      (select count(*)::int from journals) as journals,
      (select count(*)::int from stock_movements) as stock_movements,
      (select count(*)::int from users) as users
  `);
  console.log("\nSeed complete:", JSON.stringify((summary.rows as Record<string, number>[])[0]));
  console.log("Demo password for every demo account: Demo@2025 (fictional demo data only)");
  console.log("  Platform admin : admin@universalbilling.demo");
  console.log("  DEMO-RETAIL    : owner@aranretail.demo · cashier@aranretail.demo · accountant@aranretail.demo");
  console.log("  DEMO-FOOD      : owner@kovaitiffin.demo · cashier@kovaitiffin.demo");
  void retailAccountantUser;
  void tenantModules;
  void hashPassword;
  void setTenantStatus;
  void pool;
}

main()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error("SEED FAILED:", error);
    await pool.end();
    process.exit(1);
  });
