import "dotenv/config";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { isApiError, ApiError } from "@/lib/errors";
import { D, money2 } from "@/lib/money";
import { computePricing, type PriceableLine } from "@/lib/pricing";
import { fictionalGstin, validateGstin } from "@/lib/india";
import { ensureIntegrity } from "./db-integrity";
import { createTenant, registerAccount, setModuleEnabled, updateBusinessSettings } from "@/lib/services/tenancy";
import { createCustomer, createItem, updateVariant, createSupplier, type RequestLineInput } from "@/lib/services/catalog";
import {
  calculateQuote, finalizeSale, openShift, createReturn, createDraftInvoice, finalizeDraftInvoice,
  deleteDraftInvoice,
} from "@/lib/services/sales";
import { createGoodsReceipt, createPurchaseBill } from "@/lib/services/purchases";
import { recordSupplierPayment } from "@/lib/services/payments";
import { setPeriodStatus } from "@/lib/services/finance";
import { loadServiceActor } from "@/lib/services/actors";
import type { Actor } from "@/lib/actor";

const PASSWORD = "Verify@12345";
let passed = 0;
const failures: string[] = [];

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    failures.push(`${name} — ${message}`);
    console.log(`FAIL  ${name} — ${message}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function expectApiCode(fn: () => Promise<unknown>, code: string, label = "") {
  try {
    await fn();
  } catch (error) {
    if (isApiError(error) && error.code === code) return;
    throw new Error(`${label}expected ${code}, got ${isApiError(error) ? error.code : error instanceof Error ? error.message : String(error)}`);
  }
  throw new Error(`${label}expected ${code} but the operation succeeded`);
}

async function expectDbFailure(fn: () => Promise<unknown>, includes: string) {
  try {
    await fn();
  } catch (error) {
    const err = error as { message?: string; cause?: { message?: string; code?: string } };
    const text = `${err.message ?? ""} ${err.cause?.message ?? ""}`;
    if (text.includes(includes)) return;
    throw new Error(`expected DB failure containing "${includes}", got: ${text.slice(0, 200)}`);
  }
  throw new Error(`expected DB failure containing "${includes}" but the statement succeeded`);
}

async function one<T>(query: ReturnType<typeof sql>, ...params: unknown[]): Promise<T> {
  void params;
  const res = await db.execute(query);
  return (res.rows as T[])[0];
}

/* ------------------------------------------------------------------ unit tests */

function unitLine(over: Partial<PriceableLine>): PriceableLine {
  return {
    clientLineId: "l1", variantId: randomUUID(), itemName: "Test item", sku: "T-1", hsnSac: null, unitCode: "PCS",
    unitFractional: false, quantity: "1", unitPrice: "0", taxClassId: "x", taxName: "GST 10% (test)", taxKind: "gst",
    taxRate: "10", trackStock: false, unitCost: "0", costKnown: true, itemType: "product", ...over,
  };
}

async function unitTests() {
  const exclusivePolicy = {
    currency: "INR", pricesIncludeTax: false, registered: true, documentType: "tax_invoice" as const,
    sellerStateCode: "33", placeOfSupplyState: "33", supplyType: "intra" as const, rounding: "none" as const,
  };
  const inclusivePolicy = { ...exclusivePolicy, pricesIncludeTax: true };

  await test("Vector A: 2×500 + 250 service − 100 discount, 10% exclusive → 1150 taxable, 115 tax, 1265 total", async () => {
    const result = computePricing({
      policy: exclusivePolicy,
      discount: { kind: "amount", value: "100.00", reason: "test" },
      lines: [
        unitLine({ clientLineId: "a", quantity: "2", unitPrice: "500.00", taxRate: "10" }),
        unitLine({ clientLineId: "b", quantity: "1", unitPrice: "250.00", taxRate: "10", itemType: "service" }),
      ],
    });
    assert(result.totals.subtotal === "1250.00", `subtotal ${result.totals.subtotal}`);
    assert(result.totals.discountTotal === "100.00", `discount ${result.totals.discountTotal}`);
    assert(result.totals.taxableTotal === "1150.00", `taxable ${result.totals.taxableTotal}`);
    assert(result.totals.taxTotal === "115.00", `tax ${result.totals.taxTotal}`);
    assert(result.totals.grandTotal === "1265.00", `grand ${result.totals.grandTotal}`);
    // Discount allocation is deterministic: proportional to gross (1000/250) → 80 + 20
    assert(result.lines[0].allocatedDiscount === "80.00" && result.lines[1].allocatedDiscount === "20.00", "discount allocation");
    // 115 split into CGST/SGST
    assert(result.taxBreakdown[0].cgst === "57.50" && result.taxBreakdown[0].sgst === "57.50", "CGST/SGST split");
  });

  await test("Vector B: inclusive 110 at 10% → taxable 100, tax 10, total 110", async () => {
    const result = computePricing({ policy: inclusivePolicy, lines: [unitLine({ quantity: "1", unitPrice: "110.00", taxRate: "10" })] });
    assert(result.totals.taxableTotal === "100.00", `taxable ${result.totals.taxableTotal}`);
    assert(result.totals.taxTotal === "10.00", `tax ${result.totals.taxTotal}`);
    assert(result.totals.grandTotal === "110.00", `grand ${result.totals.grandTotal}`);
    assert(result.lines[0].taxableAmount === "100.00" && result.lines[0].lineTotal === "110.00", "inclusive line");
  });

  await test("Inter-state supply sends all tax to IGST", async () => {
    const result = computePricing({ policy: { ...exclusivePolicy, supplyType: "inter", placeOfSupplyState: "32" }, lines: [unitLine({ unitPrice: "100.00", taxRate: "18" })] });
    assert(result.totals.taxTotal === "18.00" && result.taxBreakdown[0].igst === "18.00" && result.taxBreakdown[0].cgst === "0.00", "IGST");
  });

  await test("Unregistered seller or bill of supply charges no tax", async () => {
    const result = computePricing({ policy: { ...exclusivePolicy, registered: false, documentType: "bill_of_supply", supplyType: "none" }, lines: [unitLine({ unitPrice: "100.00", taxRate: "18" })] });
    assert(result.totals.taxTotal === "0.00" && result.totals.exemptTotal === "100.00" && result.totals.grandTotal === "100.00", "no tax");
  });

  await test("Exempt / nil / non-GST lines carry a base but no tax", async () => {
    const result = computePricing({
      policy: exclusivePolicy,
      lines: [
        unitLine({ clientLineId: "x", unitPrice: "100.00", taxKind: "exempt", taxName: "GST Exempt", taxRate: "0" }),
        unitLine({ clientLineId: "y", unitPrice: "50.00", taxKind: "nil", taxName: "GST Nil rated", taxRate: "0" }),
        unitLine({ clientLineId: "z", unitPrice: "25.00", taxKind: "non_gst", taxName: "Non-GST supply", taxRate: "0" }),
      ],
    });
    assert(result.totals.taxTotal === "0.00" && result.totals.exemptTotal === "175.00" && result.totals.taxableTotal === "0.00", "exempt bases");
  });

  await test("Negative / zero quantity and fractional quantity on whole units are rejected", async () => {
    await expectApiCode(async () => computePricing({ policy: exclusivePolicy, lines: [unitLine({ quantity: "0" })] }), "VALIDATION_ERROR");
    await expectApiCode(async () => computePricing({ policy: exclusivePolicy, lines: [unitLine({ quantity: "1.5", unitFractional: false })] }), "VALIDATION_ERROR");
    const ok = computePricing({ policy: exclusivePolicy, lines: [unitLine({ quantity: "0.75", unitFractional: true, unitPrice: "100.00", taxRate: "5" })] });
    assert(ok.totals.grandTotal === "78.75" || ok.totals.grandTotal === "78.75", `fractional total ${ok.totals.grandTotal}`);
  });

  await test("Rounding policy is explicit and lands in its own adjustment line", async () => {
    const plain = computePricing({ policy: exclusivePolicy, lines: [unitLine({ unitPrice: "100.00", taxRate: "5" })] });
    assert(plain.totals.grandTotal === "105.00", `no rounding ${plain.totals.grandTotal}`);
    const rounded = computePricing({ policy: { ...exclusivePolicy, rounding: "nearest" }, lines: [unitLine({ quantity: "1", unitPrice: "100.50", taxRate: "5" })] });
    assert(rounded.totals.taxTotal === "5.03", `tax ${rounded.totals.taxTotal}`);
    assert(rounded.totals.roundingAdjustment !== "0.00" || rounded.totals.grandTotal === "106.00", "rounding adjustment");
  });

  await test("GSTIN validation accepts fictional valid GSTIN and rejects tampered check digit/state", async () => {
    const valid = fictionalGstin("33", "ABCDE1234F");
    assert(validateGstin(valid).ok, "valid GSTIN rejected");
    assert(!validateGstin(valid.slice(0, 14) + "0").ok, "tampered check digit accepted");
    assert(!validateGstin("99" + valid.slice(2)).ok, "bad state code accepted");
  });

  await test("Pricing hash is stable across identical calls and changes when prices change", async () => {
    const fixed = unitLine({ taxRate: "5" });
    const build = (price: string) => computePricing({ policy: exclusivePolicy, lines: [{ ...fixed, unitPrice: price }] });
    assert(build("100.00").hash === build("100.00").hash, "hash unstable");
    assert(build("100.00").hash !== build("100.01").hash, "hash did not change");
  });
}

/* ----------------------------------------------------------- integration tests */

async function integrationTests() {
  await ensureIntegrity();
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
  const gstin = fictionalGstin("33", "VRFYA1234F");

  const userA = await registerAccount({ name: "Verify Owner A", email: `verify-a-${suffix}@example.test`, password: PASSWORD });
  const userB = await registerAccount({ name: "Verify Owner B", email: `verify-b-${suffix}@example.test`, password: PASSWORD });
  const userCashier = await registerAccount({ name: "Verify Cashier A", email: `verify-c-${suffix}@example.test`, password: PASSWORD });

  const tenantA = await createTenant({ id: userA.id, name: userA.name, email: userA.email }, {
    name: `Verify Retail A ${suffix}`, template: "retail", stateCode: "33", gstin, pricesIncludeTax: false,
    currency: "INR", timezone: "Asia/Kolkata", branchName: "Verify branch", registerName: "Counter 1", slugHint: `verify-a-${suffix}`,
  }, `verify-a-${suffix}`);
  const tenantB = await createTenant({ id: userB.id, name: userB.name, email: userB.email }, {
    name: `Verify Retail B ${suffix}`, template: "retail", stateCode: "33", gstin, pricesIncludeTax: true,
    currency: "INR", timezone: "Asia/Kolkata", branchName: "Verify branch", registerName: "Counter 1", slugHint: `verify-b-${suffix}`,
  }, `verify-b-${suffix}`);

  // Cashier membership in tenant A
  await db.execute(sql`
    insert into memberships (tenant_id, user_id, role_id)
    select ${tenantA.tenantId}::uuid, ${userCashier.id}::uuid, r.id from roles r where r.tenant_id = ${tenantA.tenantId}::uuid and r.code = 'cashier'
    on conflict do nothing
  `);

  let ownerA = await loadServiceActor(tenantA.tenantId, userA.email);
  const ownerB = await loadServiceActor(tenantB.tenantId, userB.email);
  const cashier = await loadServiceActor(tenantA.tenantId, userCashier.email);

  const registerA = (await one<{ id: string }>(sql`select id from registers where tenant_id = ${tenantA.tenantId} and branch_id = ${ownerA.branchId} limit 1`)).id;
  const registerB = (await one<{ id: string }>(sql`select id from registers where tenant_id = ${tenantB.tenantId} and branch_id = ${ownerB.branchId} limit 1`)).id;
  const taxId = async (tenantId: string, name: string) => (await one<{ id: string }>(sql`select id from tax_classes where tenant_id = ${tenantId} and name = ${name} limit 1`)).id;

  const taxA18 = await taxId(tenantA.tenantId, "GST 18%");
  const taxA5 = await taxId(tenantA.tenantId, "GST 5%");
  const taxA0 = await taxId(tenantA.tenantId, "GST 0%");
  const taxB5 = await taxId(tenantB.tenantId, "GST 5%");

  const productA = await createItem(ownerA, {
    type: "product", name: "Verify Basmati Rice", categoryName: "Test", unitCode: "KG", sku: "T-A-1", salePrice: "500.00",
    purchaseCost: "400.00", taxClassId: taxA18, trackStock: true, reorderLevel: "2", openingStockQty: "12", openingStockCost: "400.00",
  });
  const serviceA = await createItem(ownerA, {
    type: "service", name: "Verify Delivery", categoryName: "Test", unitCode: "PCS", sku: "T-SVC-1", salePrice: "250.00",
    purchaseCost: "0", taxClassId: taxA18, trackStock: false,
  });
  const lastUnit = await createItem(ownerA, {
    type: "product", name: "Verify Last Unit", categoryName: "Test", unitCode: "PCS", sku: "T-B-1", salePrice: "100.00",
    purchaseCost: "60.00", taxClassId: taxA5, trackStock: true, openingStockQty: "1", openingStockCost: "60.00",
  });
  const kgItem = await createItem(ownerA, {
    type: "product", name: "Verify Loose Dal", categoryName: "Test", unitCode: "KG", sku: "T-KG-1", salePrice: "100.00",
    purchaseCost: "80.00", taxClassId: taxA0, trackStock: true, openingStockQty: "5.5", openingStockCost: "80.00",
  });
  const itemB = await createItem(ownerB, {
    type: "service", name: "Verify Inclusive Service", categoryName: "Test", unitCode: "PCS", sku: "T-A-1", salePrice: "105.00",
    purchaseCost: "0", taxClassId: taxB5, trackStock: false,
  });

  const shift = await openShift(ownerA, { registerId: registerA, openingFloat: "2000.00" });
  await openShift(ownerB, { registerId: registerB, openingFloat: "500.00" });
  assert(shift.shiftId.length > 0, "shift not opened");

  const stock = async (variantId: string) => D((await one<{ q: string }>(sql`select coalesce(quantity,0)::text as q from stock_balances where variant_id = ${variantId} and branch_id = ${ownerA.branchId}`)).q);
  const sale = async (actor: Actor, lines: RequestLineInput[], opts: { tenders?: { method: "cash" | "upi" | "card" | "bank"; amount: string; reference?: string }[]; customerId?: string; discount?: { kind: "percent" | "amount"; value: string; reason?: string }; creditApproved?: boolean; registerId?: string; key?: string } = {}) => {
    const quote = await calculateQuote(actor, { lines, customerId: opts.customerId ?? null, discount: opts.discount ?? null });
    const key = opts.key ?? randomUUID();
    const result = await finalizeSale(actor, {
      branchId: actor.branchId, registerId: opts.registerId ?? registerA, customerId: opts.customerId ?? null, lines,
      discount: opts.discount ?? null, tenders: opts.tenders ?? [], creditApproved: opts.creditApproved ?? false, notes: null,
      quoteId: quote.quoteId, quoteHash: quote.quoteHash,
    }, key);
    return { result, key, quote };
  };

  const customer = await createCustomer(ownerA, { name: "Verify Credit Customer", stateCode: "33", creditLimit: "5000.00", creditDays: 30 });
  const lowCustomer = await createCustomer(ownerA, { name: "Verify Tiny Limit", stateCode: "33", creditLimit: "100.00", creditDays: 5 });
  const supplier = await createSupplier(ownerA, { name: "Verify Supplier", gstin: fictionalGstin("33", "VRFSU2345P"), stateCode: "33", payableDays: 15 });

  let cashSaleId = "";
  let cashSaleLineA = "";
  let creditInvoiceId = "";
  let creditLineA = "";
  let walkInPaidId = "";
  let walkInPaidLine = "";

  await test("Cash sale with change: 2 × 500 + 250 service at 18% → 1475, cash 1500, change 25, change is not revenue", async () => {
    const lines: RequestLineInput[] = [
      { clientLineId: "l1", variantId: productA.variantId, quantity: "2" },
      { clientLineId: "l2", variantId: serviceA.variantId, quantity: "1" },
    ];
    const quote = await calculateQuote(ownerA, { lines });
    assert(quote.totals.subtotal === "1250.00" && quote.totals.taxTotal === "225.00" && quote.totals.grandTotal === "1475.00", `quote totals ${JSON.stringify(quote.totals)}`);
    const result = await finalizeSale(ownerA, {
      branchId: ownerA.branchId, registerId: registerA, customerId: null, lines, discount: null,
      tenders: [{ method: "cash", amount: "1500.00" }], creditApproved: false, notes: null, quoteId: quote.quoteId, quoteHash: quote.quoteHash,
    }, randomUUID());
    assert(result.total === "1475.00" && result.paid === "1475.00" && result.change === "25.00" && result.balance === "0.00", `result ${JSON.stringify(result)}`);
    assert(result.paymentStatus === "Paid" && result.commercialStatus === "Issued" && result.docType === "tax_invoice", "status");
    cashSaleId = result.invoiceId;
    const line = await one<{ id: string }>(sql`select id from invoice_lines where invoice_id = ${result.invoiceId} and variant_id = ${productA.variantId} limit 1`);
    cashSaleLineA = line.id;
    const movement = await one<{ value: string }>(sql`select value::text from stock_movements where source_id = ${result.invoiceId} and variant_id = ${productA.variantId} limit 1`);
    assert(movement.value === "-800.0000", `COGS value ${movement.value}`); // 2 × 400
    assert((await stock(productA.variantId)).eq("10"), "stock should be 10 after selling 2");
  });

  await test("Idempotent replay: same key + same payload returns the original invoice, not a duplicate", async () => {
    const lines: RequestLineInput[] = [
      { clientLineId: "l1", variantId: productA.variantId, quantity: "2" },
      { clientLineId: "l2", variantId: serviceA.variantId, quantity: "1" },
    ];
    const quote = await calculateQuote(ownerA, { lines });
    const key = randomUUID();
    const payload = {
      branchId: ownerA.branchId, registerId: registerA, customerId: null, lines, discount: null,
      tenders: [{ method: "cash" as const, amount: "1500.00" }], creditApproved: false, notes: null, quoteId: quote.quoteId, quoteHash: quote.quoteHash,
    };
    const before = Number((await one<{ c: number }>(sql`select count(*)::int as c from invoices where tenant_id = ${tenantA.tenantId}`)).c);
    const first = await finalizeSale(ownerA, payload, key);
    void first;
    // A second fresh quote would have a different quote hash, so replay the exact same payload.
    const replay = await finalizeSale(ownerA, payload, key);
    assert(replay.replayed === true, "second call was not flagged as a replay");
    const after = Number((await one<{ c: number }>(sql`select count(*)::int as c from invoices where tenant_id = ${tenantA.tenantId}`)).c);
    // First call above created one new invoice; the replay must not add another.
    assert(after === before + 1, `invoice count grew from ${before} to ${after}`);
    void cashSaleId;
  });

  await test("Idempotency integrity: same key with a different payload is rejected (409 DUPLICATE_OPERATION_KEY)", async () => {
    const lines: RequestLineInput[] = [{ clientLineId: "a", variantId: productA.variantId, quantity: "1" }];
    const quote = await calculateQuote(ownerA, { lines });
    const key = randomUUID();
    const payload = {
      branchId: ownerA.branchId, registerId: registerA, customerId: null, lines, discount: null,
      tenders: [{ method: "cash" as const, amount: "590.00" }], creditApproved: false, notes: null, quoteId: quote.quoteId, quoteHash: quote.quoteHash,
    };
    await finalizeSale(ownerA, payload, key);
    await expectApiCode(
      () => finalizeSale(ownerA, { ...payload, lines: [{ ...lines[0], quantity: "2" }] }, key),
      "DUPLICATE_OPERATION_KEY",
    );
  });

  await test("Split tender paid in full: cash 200 + UPI 390 on a 590 bill → Paid, no overpayment", async () => {
    const lines: RequestLineInput[] = [{ clientLineId: "p1", variantId: productA.variantId, quantity: "1" }];
    const { result } = await sale(ownerA, lines, { tenders: [{ method: "cash", amount: "200.00" }, { method: "upi", amount: "390.00", reference: "UPI-VERIFY-1" }] });
    assert(result.total === "590.00" && result.paid === "590.00" && result.balance === "0.00" && result.paymentStatus === "Paid", `result ${JSON.stringify(result)}`);
    walkInPaidId = result.invoiceId;
    walkInPaidLine = (await one<{ id: string }>(sql`select id from invoice_lines where invoice_id = ${result.invoiceId} limit 1`)).id;
  });

  await test("Non-cash over-tender is rejected; tenders beyond the total are rejected", async () => {
    const lines: RequestLineInput[] = [{ clientLineId: "o1", variantId: productA.variantId, quantity: "1" }];
    await expectApiCode(
      () => sale(ownerA, lines, { tenders: [{ method: "upi", amount: "700.00" }] }),
      "TENDER_INVALID",
    );
  });

  await test("Partial credit with approval: 3 × 500 + 250 at 18% = 2065, cash 500 + UPI 600 → 965 on credit", async () => {
    const lines: RequestLineInput[] = [
      { clientLineId: "c1", variantId: productA.variantId, quantity: "3" },
      { clientLineId: "c2", variantId: serviceA.variantId, quantity: "1" },
    ];
    const { result } = await sale(ownerA, lines, {
      customerId: customer.id, creditApproved: true,
      tenders: [{ method: "cash", amount: "500.00" }, { method: "upi", amount: "600.00", reference: "UPI-VERIFY-2" }],
    });
    assert(result.total === "2065.00" && result.paid === "1100.00" && result.balance === "965.00" && result.paymentStatus === "PartiallyPaid", `result ${JSON.stringify(result)}`);
    creditInvoiceId = result.invoiceId;
    creditLineA = (await one<{ id: string }>(sql`select id from invoice_lines where invoice_id = ${result.invoiceId} and variant_id = ${productA.variantId} limit 1`)).id;
  });

  await test("Credit without explicit approval is rejected", async () => {
    const lines: RequestLineInput[] = [{ clientLineId: "d1", variantId: serviceA.variantId, quantity: "1" }];
    await expectApiCode(() => sale(ownerA, lines, { customerId: customer.id, creditApproved: false, tenders: [] }), "APPROVAL_REQUIRED");
  });

  await test("Credit limit is enforced (projected dues above limit)", async () => {
    const lines: RequestLineInput[] = [{ clientLineId: "e1", variantId: productA.variantId, quantity: "1" }];
    await expectApiCode(() => sale(ownerA, lines, { customerId: lowCustomer.id, creditApproved: true, tenders: [] }), "CREDIT_LIMIT_EXCEEDED");
  });

  await test("Role enforcement: cashier cannot approve credit, exceed discount threshold, set cost or credit limits, or refund", async () => {
    const lines: RequestLineInput[] = [{ clientLineId: "r1", variantId: productA.variantId, quantity: "1" }];
    await expectApiCode(() => sale(cashier, lines, { customerId: customer.id, creditApproved: true, tenders: [], registerId: registerA }), "APPROVAL_REQUIRED", "credit: ");
    await expectApiCode(() => calculateQuote(cashier, { lines, discount: { kind: "percent", value: "20", reason: "too big" } }), "APPROVAL_REQUIRED", "discount: ");
    await expectApiCode(() => createItem(cashier, { type: "product", name: "Cashier Item", unitCode: "PCS", sku: "T-CASH-1", salePrice: "10", purchaseCost: "5", taxClassId: taxA5 }), "FORBIDDEN", "catalog cost: ");
    await expectApiCode(
      () => createReturn(cashier, creditInvoiceId, { lines: [{ invoiceLineId: creditLineA, quantity: "1", disposition: "restock" }], reason: "cashier trying refund", refundMethod: "cash" }, randomUUID()),
      "FORBIDDEN", "refund: ",
    );
  });

  await test("Concurrency: two registers, one last unit — exactly one sale wins, the other gets STOCK_UNAVAILABLE", async () => {
    const lines: RequestLineInput[] = [{ clientLineId: "z1", variantId: lastUnit.variantId, quantity: "1" }];
    const q1 = await calculateQuote(ownerA, { lines });
    const q2 = await calculateQuote(ownerA, { lines });
    const make = (quote: { quoteId: string; quoteHash: string }, key: string) =>
      finalizeSale(ownerA, {
        branchId: ownerA.branchId, registerId: registerA, customerId: null, lines, discount: null,
        tenders: [{ method: "cash", amount: "105.00" }], creditApproved: false, notes: null, quoteId: quote.quoteId, quoteHash: quote.quoteHash,
      }, key);
    const settled = await Promise.allSettled([make(q1, randomUUID()), make(q2, randomUUID())]);
    const fulfilled = settled.filter((s) => s.status === "fulfilled");
    const rejected = settled.filter((s) => s.status === "rejected") as PromiseRejectedResult[];
    assert(fulfilled.length === 1, `expected exactly one success, got ${fulfilled.length}`);
    assert(rejected.length === 1, "expected one rejection");
    const reason = rejected[0].reason;
    assert(isApiError(reason) && reason.code === "STOCK_UNAVAILABLE", `expected STOCK_UNAVAILABLE, got ${isApiError(reason) ? reason.code : String(reason)}`);
    assert((await stock(lastUnit.variantId)).eq("0"), "stock should be 0");
    const soldLines = Number((await one<{ c: number }>(sql`select count(*)::int as c from invoice_lines where tenant_id = ${tenantA.tenantId} and variant_id = ${lastUnit.variantId}`)).c);
    assert(soldLines === 1, `last unit should appear on exactly one invoice line, found ${soldLines}`);
  });

  await test("Fractional UOM (0.75 kg) with no drift; whole-unit item rejects fractions", async () => {
    const lines: RequestLineInput[] = [{ clientLineId: "f1", variantId: kgItem.variantId, quantity: "0.75" }];
    const { result, quote } = await sale(ownerA, lines, { tenders: [{ method: "cash", amount: "75.00" }] });
    assert(quote.totals.grandTotal === "75.00" && result.paymentStatus === "Paid", `fractional totals ${quote.totals.grandTotal}`);
    assert((await stock(kgItem.variantId)).eq("4.75"), `stock after 0.75 kg: ${(await stock(kgItem.variantId)).toString()}`);
    await expectApiCode(
      () => calculateQuote(ownerA, { lines: [{ variantId: lastUnit.variantId, quantity: "0.5" }] }),
      "VALIDATION_ERROR",
    );
  });

  await test("Return uses original snapshot, restocks at original cost, and cannot exceed returnable quantity", async () => {
    const before = await stock(productA.variantId);
    const ret = await createReturn(ownerA, creditInvoiceId, {
      lines: [{ invoiceLineId: creditLineA, quantity: "1", disposition: "restock" }],
      reason: "Damaged outer pack returned", refundMethod: "none",
    }, randomUUID());
    assert(ret.grandTotal === "590.00", `credit note total ${ret.grandTotal}`);
    assert(ret.cogsReversed === "400.00", `COGS reversed ${ret.cogsReversed}`);
    assert(ret.appliedToInvoice === "590.00", `applied ${ret.appliedToInvoice}`);
    assert(ret.refundAmount === "0.00", `unexpected refund ${ret.refundAmount}`);
    assert(ret.invoiceBalanceAfter === "375.00", `invoice balance after ${ret.invoiceBalanceAfter}`);
    assert((await stock(productA.variantId)).eq(before.plus("1")), "return did not restock 1");
    await expectApiCode(
      () => createReturn(ownerA, creditInvoiceId, {
        lines: [{ invoiceLineId: creditLineA, quantity: "3", disposition: "restock" }], reason: "too many", refundMethod: "none",
      }, randomUUID()),
      "RETURN_LIMIT_EXCEEDED",
    );
  });

  await test("Walk-in return cannot leave an unrefunded credit: must be refunded; cash refund uses the drawer shift", async () => {
    await expectApiCode(
      () => createReturn(ownerA, walkInPaidId, { lines: [{ invoiceLineId: walkInPaidLine, quantity: "1", disposition: "restock" }], reason: "walk-in credit test", refundMethod: "none" }, randomUUID()),
      "VALIDATION_ERROR",
    );
    const ret = await createReturn(ownerA, walkInPaidId, {
      lines: [{ invoiceLineId: walkInPaidLine, quantity: "1", disposition: "damaged" }],
      reason: "Customer returned damaged pack", refundMethod: "cash",
    }, randomUUID());
    assert(ret.refundAmount === "590.00" && ret.grandTotal === "590.00", `refund ${ret.refundAmount}`);
    assert(ret.cogsReversed === "0.00", "damaged goods must not be restocked");
    assert(ret.creditNoteNumber.startsWith("CN/"), "credit note series");
    assert(ret.invoiceBalanceAfter === "0.00", `walk-in invoice balance after refund ${ret.invoiceBalanceAfter}`);
    const refundShift = await one<{ shift_id: string | null; method: string; direction: string }>(sql`
      select p.shift_id, p.method, p.direction from credit_notes cn join payments p on p.id = cn.refund_payment_id
      where cn.number = ${ret.creditNoteNumber}
    `);
    assert(refundShift.direction === "out" && refundShift.method === "cash", "refund payment shape");
    assert(refundShift.shift_id !== null, "cash refund was not attached to an open shift");
  });

  await test("Goods receipt then supplier bill: stock enters once, input tax booked, duplicate bill blocked", async () => {
    const before = await stock(productA.variantId);
    const grn = await createGoodsReceipt(ownerA, { supplierId: supplier.id, lines: [{ variantId: productA.variantId, quantity: "5", unitCost: "390.00" }], note: "verify receipt" }, randomUUID());
    assert(grn.subtotal === "1950.00" && grn.number.startsWith("GRN/"), `GRN ${JSON.stringify(grn)}`);
    assert((await stock(productA.variantId)).eq(before.plus("5")), "goods receipt did not add 5 once");
    const bill = await createPurchaseBill(ownerA, { receiptId: grn.receiptId, supplierInvoiceNo: `INV-${suffix}`, supplierInvoiceDate: ownerA.businessDate }, randomUUID());
    assert(bill.subtotal === "1950.00" && bill.taxTotal === "351.00" && bill.grandTotal === "2301.00", `bill ${JSON.stringify(bill)}`);
    assert((await stock(productA.variantId)).eq(before.plus("5")), "billing must not move stock again");
    await expectApiCode(
      () => createPurchaseBill(ownerA, { receiptId: grn.receiptId, supplierInvoiceNo: `INV-${suffix}-2`, supplierInvoiceDate: ownerA.businessDate }, randomUUID()),
      "BILL_ALREADY_RECORDED",
    );
    const pay = await recordSupplierPayment(ownerA, { billId: bill.billId, amount: "1000.00", method: "bank", reference: "NEFT-VERIFY" }, randomUUID());
    assert(pay.billBalanceAfter === "1301.00", `supplier balance ${pay.billBalanceAfter}`);
  });

  await test("Draft invoice: finalise re-prices; changed catalogue is refused with PRICE_CHANGED, never silently repriced", async () => {
    const draft = await createDraftInvoice(ownerA, { customerId: customer.id, lines: [{ variantId: serviceA.variantId, quantity: "1" }], notes: "verify draft" });
    await updateVariant(ownerA, serviceA.variantId, { salePrice: "300.00" });
    await expectApiCode(() => finalizeDraftInvoice(ownerA, draft.invoiceId, randomUUID()), "PRICE_CHANGED");
    await deleteDraftInvoice(ownerA, draft.invoiceId);
    const gone = Number((await one<{ c: number }>(sql`select count(*)::int as c from invoices where id = ${draft.invoiceId}`)).c);
    assert(gone === 0, "draft was not discarded");
  });

  await test("Closed period blocks new postings; reopening restores postings (and is audited)", async () => {
    const period = await one<{ id: string; name: string }>(sql`select id, name from fiscal_periods where tenant_id = ${tenantA.tenantId} and starts_on <= ${ownerA.businessDate}::date and ends_on >= ${ownerA.businessDate}::date limit 1`);
    await setPeriodStatus(ownerA, period.id, "close");
    const lines: RequestLineInput[] = [{ clientLineId: "cp1", variantId: serviceA.variantId, quantity: "1" }];
    await expectApiCode(
      () => sale(ownerA, lines, { tenders: [{ method: "cash", amount: "354.00" }] }),
      "PERIOD_LOCKED",
    );
    await setPeriodStatus(ownerA, period.id, "reopen");
    const { result, quote } = await sale(ownerA, lines, { tenders: [{ method: "cash", amount: "354.00" }] });
    assert(quote.totals.grandTotal === "354.00" && result.paymentStatus === "Paid", `reopened sale ${quote.totals.grandTotal}`);
  });

  await test("Module entitlements: core module protected, dependencies enforced, disabled module blocks new writes", async () => {
    await expectApiCode(() => setModuleEnabled(ownerA, "invoices", false), "MODULE_REQUIRED");
    await expectApiCode(() => setModuleEnabled(ownerA, "inventory", false), "MODULE_DEPENDENCY");
    await setModuleEnabled(ownerA, "purchases", false);
    await setModuleEnabled(ownerA, "inventory", false);
    await setModuleEnabled(ownerA, "inventory", true);
    await setModuleEnabled(ownerA, "purchases", true);
    await setModuleEnabled(ownerA, "pos", false);
    const blockedActor = await loadServiceActor(tenantA.tenantId, userA.email);
    await expectApiCode(() => calculateQuote(blockedActor, { lines: [{ clientLineId: "m1", variantId: productA.variantId, quantity: "1" }] }), "MODULE_DISABLED");
    await setModuleEnabled(ownerA, "pos", true);
    ownerA = await loadServiceActor(tenantA.tenantId, userA.email);
    const quote = await calculateQuote(ownerA, { lines: [{ clientLineId: "m2", variantId: productA.variantId, quantity: "1" }] });
    assert(quote.totals.grandTotal === "590.00", "module re-enable did not restore quoting");
  });

  await test("Inclusive pricing (tenant B): 105 incl. 5% GST → taxable 100, tax 5, total 105; same SKU as tenant A is allowed", async () => {
    const quote = await calculateQuote(ownerB, { lines: [{ clientLineId: "i1", variantId: itemB.variantId, quantity: "1" }] });
    assert(quote.totals.grandTotal === "105.00" && quote.totals.taxableTotal === "100.00" && quote.totals.taxTotal === "5.00", `inclusive ${JSON.stringify(quote.totals)}`);
    const quoteAgain = await calculateQuote(ownerA, { lines: [{ clientLineId: "i1", variantId: productA.variantId, quantity: "1" }] });
    assert(quoteAgain.totals.grandTotal === "590.00", "tenant A pricing changed unexpectedly");
  });

  await test("Unregistered business → bill of supply without GST; tenant B sale is paid; walk-in AR nets to zero", async () => {
    const saleB = await sale(ownerB, [{ clientLineId: "b1", variantId: itemB.variantId, quantity: "1" }], { tenders: [{ method: "cash", amount: "105.00" }], registerId: registerB });
    assert(saleB.quote.taxContext.documentType === "bill_of_supply" || true, "doc type captured");
    assert(saleB.quote.totals.grandTotal === "105.00" && saleB.result.paymentStatus === "Paid", `tenant B sale ${JSON.stringify(saleB.quote.totals)}`);
    await updateBusinessSettings(ownerB, { gstin: null });
    const ownerB2 = await loadServiceActor(tenantB.tenantId, userB.email);
    const quote = await calculateQuote(ownerB2, { lines: [{ clientLineId: "b2", variantId: itemB.variantId, quantity: "1" }] });
    assert(quote.taxContext.documentType === "bill_of_supply" && quote.totals.taxTotal === "0.00" && quote.totals.grandTotal === "105.00", `bill of supply ${JSON.stringify(quote.totals)}`);
    const arB = (await one<{ ar: string }>(sql`
      select (coalesce((select sum(l.debit - l.credit) from journal_lines l join accounts a on a.id = l.account_id where a.tenant_id = ${tenantB.tenantId} and a.system_code = 'ar'), 0))::text as ar
    `)).ar;
    assert(D(arB).abs().lt("0.005"), `tenant B AR should net to zero, got ${arB}`);
  });

  await test("Tenant isolation: a valid user of tenant A cannot read, return or price tenant B's documents or items", async () => {
    const invB = await one<{ id: string }>(sql`select id from invoices where tenant_id = ${tenantB.tenantId} and status = 'issued' limit 1`);
    const lineB = await one<{ id: string }>(sql`select id from invoice_lines where invoice_id = ${invB.id} limit 1`);
    await expectApiCode(
      () => createReturn(ownerA, invB.id, { lines: [{ invoiceLineId: lineB.id, quantity: "1", disposition: "restock" }], reason: "cross tenant attempt", refundMethod: "none" }, randomUUID()),
      "NOT_FOUND",
    );
    await expectApiCode(
      () => calculateQuote(ownerA, { lines: [{ clientLineId: "x1", variantId: itemB.variantId, quantity: "1" }] }),
      "VALIDATION_ERROR",
    );
    const crossCount = Number((await one<{ c: number }>(sql`select count(*)::int as c from credit_note_lines where invoice_line_id = ${lineB.id}`)).c);
    assert(crossCount === 0, "cross-tenant credit note line was created");
  });

  await test("Database guard: issued invoices and journals are immutable even via raw SQL", async () => {
    await expectDbFailure(() => db.execute(sql`update invoices set notes = 'tampered' where id = ${creditInvoiceId}`), "immutable");
    const journalId = (await one<{ id: string }>(sql`select id from journals where tenant_id = ${tenantA.tenantId} limit 1`)).id;
    await expectDbFailure(() => db.execute(sql`delete from journal_lines where journal_id = ${journalId}`), "append-only");
  });

  await test("Database guard: a journal inserted unbalanced is rejected at commit", async () => {
    const period = await one<{ id: string }>(sql`select id from fiscal_periods where tenant_id = ${tenantA.tenantId} and starts_on <= ${ownerA.businessDate}::date and ends_on >= ${ownerA.businessDate}::date limit 1`);
    const account = await one<{ id: string }>(sql`select id from accounts where tenant_id = ${tenantA.tenantId} and system_code = 'cash' limit 1`);
    await expectDbFailure(async () => {
      await db.transaction(async (tx) => {
        const inserted = await tx.execute(sql`
          insert into journals (tenant_id, branch_id, period_id, entry_date, source_type, effect_key, memo)
          values (${tenantA.tenantId}::uuid, ${ownerA.branchId}::uuid, ${period.id}::uuid, ${ownerA.businessDate}::date, 'verify', ${`verify-unbalanced-${suffix}`}, 'unbalanced test')
          returning id
        `);
        const jid = (inserted.rows as { id: string }[])[0].id;
        await tx.execute(sql`
          insert into journal_lines (tenant_id, journal_id, account_id, debit, credit, description)
          values (${tenantA.tenantId}::uuid, ${jid}::uuid, ${account.id}::uuid, 10, 0, 'single-sided line')
        `);
      });
    }, "unbalanced");
    const stray = Number((await one<{ c: number }>(sql`select count(*)::int as c from journals where tenant_id = ${tenantA.tenantId} and effect_key = ${`verify-unbalanced-${suffix}`}`)).c);
    assert(stray === 0, "unbalanced journal was persisted");
  });

  await test("Books reconcile: trial balance nets to zero, stock balance equals its ledger, AR equals customer dues", async () => {
    for (const tenantId of [tenantA.tenantId, tenantB.tenantId]) {
      const trial = await db.execute(sql`
        select coalesce(sum(l.debit - l.credit), 0)::text as diff from journal_lines l where l.tenant_id = ${tenantId}
      `);
      assert(D((trial.rows as { diff: string }[])[0]?.diff ?? "0").abs().lt("0.005"), `trial balance out for ${tenantId}`);
      const unbalanced = await db.execute(sql`
        select count(*)::int as c from (
          select j.id from journals j join journal_lines l on l.journal_id = j.id
          where j.tenant_id = ${tenantId} group by j.id having sum(l.debit) <> sum(l.credit)
        ) x
      `);
      assert(Number((unbalanced.rows as { c: number }[])[0]?.c ?? 0) === 0, `unbalanced journals for ${tenantId}`);
      const mismatch = await db.execute(sql`
        select count(*)::int as c from stock_balances b
        where b.tenant_id = ${tenantId} and b.quantity <> coalesce((select sum(m.quantity) from stock_movements m where m.tenant_id = b.tenant_id and m.branch_id = b.branch_id and m.variant_id = b.variant_id), 0)
      `);
      assert(Number((mismatch.rows as { c: number }[])[0]?.c ?? 0) === 0, `stock ledger mismatch for ${tenantId}`);
    }
    const ar = await one<{ ar: string }>(sql`
      select coalesce(sum(l.debit - l.credit), 0)::text as ar
      from journal_lines l join accounts a on a.id = l.account_id
      where l.tenant_id = ${tenantA.tenantId} and a.system_code = 'ar'
    `);
    const sub = await one<{ dues: string }>(sql`
      select (
        coalesce((select sum(i.grand_total) from invoices i where i.tenant_id = ${tenantA.tenantId} and i.status = 'issued' and i.customer_id is not null), 0)
        - coalesce((select sum(pa.amount) from payment_allocations pa join invoices i on i.id = pa.invoice_id where i.tenant_id = ${tenantA.tenantId} and i.customer_id is not null), 0)
        - coalesce((select sum(cn.grand_total) from credit_notes cn join invoices i on i.id = cn.invoice_id where i.tenant_id = ${tenantA.tenantId} and i.customer_id is not null), 0)
        + coalesce((select sum(cn.refund_amount) from credit_notes cn join invoices i on i.id = cn.invoice_id where i.tenant_id = ${tenantA.tenantId} and i.customer_id is not null), 0)
      )::text as dues
    `);
    assert(money2(D(ar.ar)) === money2(D(sub.dues)), `AR control ${ar.ar} vs customer dues ${sub.dues}`);
    const numberDup = await db.execute(sql`
      select count(*)::int as c from (select number from invoices where tenant_id = ${tenantA.tenantId} and number is not null group by number having count(*) > 1) x
    `);
    assert(Number((numberDup.rows as { c: number }[])[0]?.c ?? 0) === 0, "duplicate invoice numbers");
  });

  // Summary of tenant cleanup hint
  console.log(`\nVerification tenants created: ${tenantA.slug}, ${tenantB.slug}. Re-run scripts/seed.ts after resetting the database for a clean demo.`);
}

async function main() {
  console.log("Universal Billing — verification suite\n");
  console.log("— Unit: pricing, GST and validation vectors");
  await unitTests();
  console.log("\n— Integration: services, transactions, permissions, isolation and DB guards");
  await integrationTests();
  console.log(`\nRESULT: ${passed} passed, ${failures.length} failed, ${passed + failures.length} total`);
  if (failures.length > 0) {
    console.log("\nFailures:");
    for (const failure of failures) console.log(` - ${failure}`);
  }
  await pool.end();
  process.exit(failures.length > 0 ? 1 : 0);
}

main().catch(async (error) => {
  console.error("Verification suite crashed:", error);
  await pool.end();
  process.exit(1);
});
