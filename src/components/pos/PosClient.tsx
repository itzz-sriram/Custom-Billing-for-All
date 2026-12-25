"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ApiClientError, apiRequest, createIdempotencyGuard, errorMessage, newOperationId } from "@/lib/client";
import { D, formatMoney, formatQty, qtyText } from "@/lib/money";
import { PageHeader, Notice, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";

export type PosVariant = {
  id: string; itemName: string; variantName: string; sku: string; barcode: string | null; salePrice: string;
  itemType: string; unitCode: string; trackStock: boolean; taxName: string; taxKind: string; taxRate: string;
  category: string; available: string; onHand: string; reorderLevel: string;
};
export type PosCustomer = { id: string; name: string; gstin: string | null; stateCode: string | null; creditLimit: string };
export type PosShift = { id: string; registerId: string; registerName: string; openedAt: string; openingFloat: string };
export type HeldCart = { id: string; label: string; createdAt: string; payload: unknown };

type CartLine = {
  key: string; variantId: string; itemName: string; sku: string; unitCode: string; trackStock: boolean;
  quantity: string; price: string; taxName: string; taxRate: string; taxKind: string; available: string; fractional: boolean;
};
type Tender = { key: string; method: "cash" | "upi" | "card" | "bank"; amount: string; reference: string };
type QuoteLine = {
  clientLineId: string; variantId: string; itemName: string; sku: string; unitCode: string; quantity: string;
  unitPrice: string; grossAmount: string; allocatedDiscount: string; taxableAmount: string; taxName: string;
  taxRate: string; taxTreatment: string; taxAmount: string; lineTotal: string;
};
type Quote = {
  quoteId: string; quoteHash: string; currency: string; expiresAt: string; lines: QuoteLine[];
  totals: { subtotal: string; discountTotal: string; taxableTotal: string; exemptTotal: string; taxTotal: string; roundingAdjustment: string; grandTotal: string };
  taxBreakdown: { taxName: string; taxTreatment: string; ratePercent: string; taxableBasis: string; cgst: string; sgst: string; igst: string; total: string }[];
  warnings: string[]; taxContext: { documentType: string; supplyType: string; placeOfSupplyState: string; pricesIncludeTax: boolean; reason: string };
};
type FinalizeResult = {
  operationId: string; invoiceId: string; invoiceNumber: string; total: string; paid: string; balance: string; change: string;
  paymentStatus: string; docType: string; supplyType: string; regulatoryStatus: string; currency: string; receiptUrl: string;
};

const FRACTIONAL = new Set(["KG", "LTR", "MTR", "HRS"]);
const DEC6 = /^\d+(\.\d{1,6})?$/;

function simulate(tenders: Tender[], total: string) {
  let remaining = D(total);
  let applied = D(0);
  let change = D(0);
  let overNonCash = false;
  for (const t of tenders) {
    if (!/^\d+(\.\d{1,2})?$/.test(t.amount.trim()) || D(t.amount).lte(0)) continue;
    const amount = D(t.amount);
    if (remaining.lte(0) || amount.gt(remaining)) {
      if (t.method === "cash") {
        change = change.plus(remaining.gt(0) ? amount.minus(remaining) : amount);
        if (remaining.gt(0)) {
          applied = applied.plus(remaining);
          remaining = D(0);
        }
      } else {
        overNonCash = true;
      }
      continue;
    }
    applied = applied.plus(amount);
    remaining = remaining.minus(amount);
  }
  return { applied, change, balance: remaining, overNonCash };
}

export default function PosClient({
  slug,
  currency,
  cashierName,
  shift,
  variants,
  customers,
  initialHeld,
  canCredit,
  canOverrideDiscount,
  discountThreshold,
  gstRegistered,
  pricesIncludeTax,
}: {
  slug: string;
  currency: string;
  cashierName: string;
  shift: PosShift;
  variants: PosVariant[];
  customers: PosCustomer[];
  initialHeld: HeldCart[];
  canCredit: boolean;
  canOverrideDiscount: boolean;
  discountThreshold: string;
  gstRegistered: boolean;
  pricesIncludeTax: boolean;
}) {
  const router = useRouter();
  const fmt = (v: string | ReturnType<typeof D>) => formatMoney(v, currency);
  const searchRef = useRef<HTMLInputElement>(null);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [step, setStep] = useState<"cart" | "review" | "success">("cart");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [favIds, setFavIds] = useState<string[]>([]);
  const [customerList, setCustomerList] = useState<PosCustomer[]>(customers);
  const [showQuickCustomer, setShowQuickCustomer] = useState(false);
  const [qcName, setQcName] = useState("");
  const [qcPhone, setQcPhone] = useState("");
  const [qcBusy, setQcBusy] = useState(false);
  const [qcError, setQcError] = useState<string | null>(null);
  const [showDiscount, setShowDiscount] = useState(false);
  const [discountKind, setDiscountKind] = useState<"none" | "percent" | "amount">("none");
  const [discountValue, setDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [opKey, setOpKey] = useState<string>("");
  const [tenders, setTenders] = useState<Tender[]>([]);
  const [creditApproved, setCreditApproved] = useState(false);
  const [success, setSuccess] = useState<FinalizeResult | null>(null);
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>(initialHeld);
  const [showHeld, setShowHeld] = useState(false);
  const [showClose, setShowClose] = useState(false);
  const [countedCash, setCountedCash] = useState("");
  const [closeNotes, setCloseNotes] = useState("");
  const [closeResult, setCloseResult] = useState<{ expectedCash: string; countedCash: string; difference: string } | null>(null);
  const [finalizeGuard] = useState(createIdempotencyGuard);

  const variantById = useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);
  const categories = useMemo(
    () => ["All", ...(favIds.length > 0 ? ["Favourites"] : []), ...Array.from(new Set(variants.map((v) => v.category)))],
    [variants, favIds.length],
  );
  const customer = customerList.find((c) => c.id === customerId) ?? null;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const savedView = localStorage.getItem("ub_pos_view");
        if (savedView === "list" || savedView === "grid") setViewMode(savedView);
        const savedFavs = localStorage.getItem(`ub_pos_favs_${slug}`);
        if (savedFavs) {
          const parsed = JSON.parse(savedFavs);
          if (Array.isArray(parsed)) setFavIds(parsed.filter((x): x is string => typeof x === "string"));
        }
      } catch {
        // ignore
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [slug]);

  function toggleFavItem(id: string) {
    setFavIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(`ub_pos_favs_${slug}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  function changeViewMode(mode: "grid" | "list") {
    setViewMode(mode);
    try {
      localStorage.setItem("ub_pos_view", mode);
    } catch {
      // ignore
    }
  }

  async function submitQuickCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!qcName.trim()) {
      setQcError("Enter a customer name.");
      return;
    }
    setQcBusy(true);
    setQcError(null);
    try {
      const created = await apiRequest<{ id: string; name: string; gstin?: string | null; stateCode?: string | null; creditLimit?: string }>(
        "/api/v1/customers",
        {
          method: "POST",
          tenantSlug: slug,
          body: { name: qcName.trim(), phone: qcPhone.trim() || null },
        },
      );
      const nextCust: PosCustomer = {
        id: created.id,
        name: created.name || qcName.trim(),
        gstin: created.gstin ?? null,
        stateCode: created.stateCode ?? null,
        creditLimit: created.creditLimit ?? "0",
      };
      setCustomerList((prev) => [...prev, nextCust].sort((a, b) => a.name.localeCompare(b.name)));
      setCustomerId(nextCust.id);
      setCreditApproved(false);
      setQcName("");
      setQcPhone("");
      setShowQuickCustomer(false);
      setNotice(`Added customer "${nextCust.name}" and selected for this basket.`);
    } catch (err) {
      setQcError(errorMessage(err));
    } finally {
      setQcBusy(false);
    }
  }

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "F2") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") {
        setShowHeld(false);
        setShowClose(false);
        if (step === "review" && !busy) {
          setStep("cart");
          setQuote(null);
          setTenders([]);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, busy]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return variants.filter((v) => {
      if (category === "Favourites") {
        if (!favIds.includes(v.id)) return false;
      } else if (category !== "All" && v.category !== category) {
        return false;
      }
      if (!q) return true;
      return (
        v.itemName.toLowerCase().includes(q) ||
        v.sku.toLowerCase().includes(q) ||
        (v.barcode ?? "").toLowerCase().includes(q)
      );
    });
  }, [variants, search, category, favIds]);

  const cartCount = lines.reduce((acc, l) => acc.plus(DEC6.test(l.quantity) ? l.quantity : 0), D(0));
  const inCartQty = (variantId: string) => D(lines.find((l) => l.variantId === variantId)?.quantity ?? "0");

  const estimate = useMemo(() => {
    const gross = lines.reduce((acc, l) => acc.plus(DEC6.test(l.quantity) ? D(l.quantity).times(l.price) : 0), D(0));
    let discount = D(0);
    if (discountKind === "percent" && /^\d+(\.\d{1,2})?$/.test(discountValue)) discount = gross.times(D(discountValue)).div(100);
    if (discountKind === "amount" && /^\d+(\.\d{1,2})?$/.test(discountValue)) discount = D(discountValue);
    if (discount.gt(gross)) discount = gross;
    const net = gross.minus(discount);
    let tax = D(0);
    if (gstRegistered && !pricesIncludeTax && gross.gt(0)) {
      for (const l of lines) {
        if (l.taxKind !== "gst" || !DEC6.test(l.quantity)) continue;
        const lineGross = D(l.quantity).times(l.price);
        const lineNet = lineGross.times(net).div(gross);
        tax = tax.plus(D(lineNet.times(D(l.taxRate)).div(100).toDecimalPlaces(2, 4)));
      }
    }
    return { gross, discount, net, tax, total: net.plus(tax) };
  }, [lines, discountKind, discountValue, gstRegistered, pricesIncludeTax]);

  function currentLinesPayload() {
    return lines.map((l) => ({ clientLineId: l.variantId, variantId: l.variantId, quantity: l.quantity.trim() }));
  }
  function buildDiscount() {
    if (discountKind === "none" || discountValue.trim() === "") return null;
    if (!/^\d+(\.\d{1,2})?$/.test(discountValue.trim())) return null;
    return { kind: discountKind, value: discountValue.trim(), reason: discountReason.trim() || null };
  }

  function clearCart() {
    setLines([]);
    setCustomerId("");
    setDiscountKind("none");
    setDiscountValue("");
    setDiscountReason("");
    setShowDiscount(false);
    setQuote(null);
    setTenders([]);
    setCreditApproved(false);
    setError(null);
  }

  function addVariant(v: PosVariant) {
    setNotice(null);
    setError(null);
    if (step === "success") setStep("cart");
    const available = D(v.available);
    if (v.trackStock) {
      const cartQty = inCartQty(v.id);
      if (available.lte(0)) {
        setNotice(`${v.itemName} is out of stock in this branch.`);
        return;
      }
      if (cartQty.gte(available)) {
        setNotice(`Only ${qtyText(available)} ${v.unitCode} of ${v.itemName} is available.`);
        return;
      }
    }
    setLines((prev) => {
      const existing = prev.find((l) => l.variantId === v.id);
      if (existing) {
        return prev.map((l) => (l.variantId === v.id ? { ...l, quantity: D(l.quantity).plus(1).toString() } : l));
      }
      return [
        ...prev,
        {
          key: v.id,
          variantId: v.id,
          itemName: v.itemName,
          sku: v.sku,
          unitCode: v.unitCode,
          trackStock: v.trackStock,
          quantity: "1",
          price: v.salePrice,
          taxName: v.taxName,
          taxRate: v.taxRate,
          taxKind: v.taxKind,
          available: v.available,
          fractional: FRACTIONAL.has(v.unitCode),
        },
      ];
    });
    if (step === "review") {
      setStep("cart");
      setQuote(null);
      setTenders([]);
    }
  }

  function addFromSearch() {
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = variants.find((v) => (v.barcode ?? "").toLowerCase() === q || v.sku.toLowerCase() === q);
    if (exact) {
      addVariant(exact);
      setSearch("");
      return;
    }
    if (filtered.length === 1) {
      addVariant(filtered[0]);
      setSearch("");
    }
  }

  function stepQty(line: CartLine, dir: 1 | -1) {
    const step = line.fractional ? "0.5" : "1";
    const next = D(DEC6.test(line.quantity) ? line.quantity : "0").plus(D(step).times(dir));
    if (next.lte(0)) {
      setLines((prev) => prev.filter((l) => l.key !== line.key));
      return;
    }
    setLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, quantity: line.fractional ? next.toString() : next.toFixed(0) } : l)));
  }

  async function refreshHeld() {
    try {
      const data = await apiRequest<{ items: HeldCart[] }>("/api/v1/pos/carts", { method: "GET", tenantSlug: slug });
      setHeldCarts(data.items);
    } catch {
      /* history panel refresh is best-effort */
    }
  }

  async function charge() {
    setError(null);
    setNotice(null);
    if (!online) {
      setError("You are offline. Billing needs a server round-trip in this release; nothing was saved or charged.");
      return;
    }
    if (lines.length === 0) {
      setNotice("Add something to the basket first.");
      return;
    }
    for (const l of lines) {
      if (!DEC6.test(l.quantity.trim()) || D(l.quantity).lte(0)) {
        setError("Quantities must be numbers greater than zero.");
        return;
      }
    }
    if (discountKind !== "none" && (discountValue.trim() === "" || !/^\d+(\.\d{1,2})?$/.test(discountValue.trim()))) {
      setError("Enter a valid discount value with up to two decimals.");
      return;
    }
    setBusy(true);
    try {
      const data = await apiRequest<Quote>("/api/v1/sales/quotes", {
        method: "POST",
        tenantSlug: slug,
        body: { customerId: customerId || null, lines: currentLinesPayload(), discount: buildDiscount() },
      });
      setQuote(data);
      setTenders([{ key: newOperationId(), method: "cash", amount: data.totals.grandTotal, reference: "" }]);
      setCreditApproved(false);
      setOpKey(newOperationId());
      setStep("review");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const sim = quote ? simulate(tenders, quote.totals.grandTotal) : null;
  const needsCredit = Boolean(sim && sim.balance.gt("0.005"));
  const validTenders = tenders
    .filter((t) => /^\d+(\.\d{1,2})?$/.test(t.amount.trim()) && D(t.amount).gt(0))
    .map((t) => ({ method: t.method, amount: t.amount.trim(), reference: t.reference.trim() || null }));
  const blockedReason = !online
    ? "You are offline. Reconnect to complete the sale."
    : needsCredit && !customer
      ? "Select a customer in the basket to carry a balance on credit."
      : needsCredit && !canCredit
        ? "This sale leaves a balance. A manager, accountant or owner must complete it."
        : needsCredit && !creditApproved
          ? "Tick the credit approval box to post the balance to the customer account."
          : null;

  async function completeSale() {
    if (!quote || !opKey) return;
    setError(null);
    if (blockedReason) {
      setError(blockedReason);
      return;
    }
    setBusy(true);
    const payload = {
      registerId: shift.registerId,
      customerId: customerId || null,
      lines: currentLinesPayload(),
      discount: buildDiscount(),
      tenders: validTenders,
      creditApproved: needsCredit ? creditApproved : false,
      notes: null,
      quoteId: quote.quoteId,
      quoteHash: quote.quoteHash,
    };
    try {
      const res = await apiRequest<FinalizeResult>("/api/v1/pos/sales/finalize", {
        method: "POST",
        tenantSlug: slug,
        body: payload,
        idempotencyKey: opKey,
      });
      setSuccess(res);
      setStep("success");
      setLines([]);
      setCustomerId("");
      setDiscountKind("none");
      setDiscountValue("");
      setDiscountReason("");
      setShowDiscount(false);
      setQuote(null);
      setTenders([]);
      setCreditApproved(false);
      setNotice(null);
      router.refresh();
      void refreshHeld();
    } catch (e) {
      if (e instanceof ApiClientError && e.code === "PRICE_CHANGED") {
        const d = e.details ?? {};
        setError(
          `The total changed from ${String(d.previousTotal ?? "?")} to ${String(d.currentTotal ?? "?")} while you were paying. Nothing was billed. Check the basket and press Charge again for a fresh quote.`,
        );
        setStep("cart");
        setQuote(null);
        setTenders([]);
      } else if (e instanceof ApiClientError && e.code === "QUOTE_EXPIRED") {
        setError("The price quote expired before payment completed. Nothing was billed. Press Charge again for a fresh quote.");
        setStep("cart");
        setQuote(null);
        setTenders([]);
      } else if (e instanceof ApiClientError && e.code === "DUPLICATE_OPERATION_KEY") {
        setError("An earlier attempt with this basket may already have completed. Open Invoices and check before starting a new sale; do not retry blindly.");
      } else {
        setError(errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }

  async function holdCart() {
    setError(null);
    if (!online) {
      setError("You are offline. Holding a cart needs the server; nothing was saved.");
      return;
    }
    if (lines.length === 0) return;
    setBusy(true);
    try {
      const now = new Date();
      await apiRequest("/api/v1/pos/carts", {
        method: "POST",
        tenantSlug: slug,
        body: {
          registerId: shift.registerId,
          customerId: customerId || null,
          label: `Held ${now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`,
          payload: {
            lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
            customerId: customerId || null,
            discountKind,
            discountValue,
            discountReason,
          },
        },
      });
      clearCart();
      setNotice("Basket held. Resume it from Held baskets — a held basket has no number and no payment.");
      await refreshHeld();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function restoreCart(id: string) {
    setError(null);
    setBusy(true);
    try {
      const data = await apiRequest<{ payload: { lines?: { variantId: string; quantity: string }[]; customerId?: string | null; discountKind?: "percent" | "amount" | "none"; discountValue?: string; discountReason?: string } }>(
        `/api/v1/pos/carts/${id}/resume`,
        { method: "POST", tenantSlug: slug },
      );
      const payload = data.payload ?? {};
      const restored: CartLine[] = [];
      const missing: string[] = [];
      for (const item of payload.lines ?? []) {
        const v = variantById.get(item.variantId);
        if (!v) {
          missing.push(item.variantId);
          continue;
        }
        restored.push({
          key: v.id, variantId: v.id, itemName: v.itemName, sku: v.sku, unitCode: v.unitCode, trackStock: v.trackStock,
          quantity: item.quantity, price: v.salePrice, taxName: v.taxName, taxRate: v.taxRate, taxKind: v.taxKind,
          available: v.available, fractional: FRACTIONAL.has(v.unitCode),
        });
      }
      setLines(restored);
      setCustomerId(payload.customerId ?? "");
      setDiscountKind(payload.discountKind ?? "none");
      setDiscountValue(payload.discountValue ?? "");
      setDiscountReason(payload.discountReason ?? "");
      setShowDiscount(Boolean(payload.discountKind && payload.discountKind !== "none"));
      setQuote(null);
      setTenders([]);
      setStep("cart");
      setShowHeld(false);
      setNotice(
        missing.length
          ? "Basket restored. Some items are no longer in the catalogue and were left out — check before charging."
          : "Basket restored. Prices are re-quoted by the server when you charge.",
      );
      await refreshHeld();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function discardHeld(id: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/pos/carts/${id}/discard`, { method: "POST", tenantSlug: slug });
      await refreshHeld();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function closeShiftSubmit() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ expectedCash: string; countedCash: string; difference: string }>("/api/v1/shifts/close", {
        method: "POST",
        tenantSlug: slug,
        body: { shiftId: shift.id, countedCash: countedCash.trim() || "0", notes: closeNotes.trim() || null },
      });
      setCloseResult(res);
      if (lines.length === 0) {
        /* nothing to warn about */
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const heldPayloadCount = heldCarts.length;
  const tiles = filtered.slice(0, 120);

  return (
    <div>
      {!online ? (
        <Notice tone="warn" className="mb-4">
          <strong>You are offline.</strong> This release is online-only: charging, holding baskets and closing a shift
          all need the server. Nothing is queued on this device and no offline sale is possible.
        </Notice>
      ) : null}

      <PageHeader
        eyebrow={`Counter · ${shift.registerName} · shift open since ${new Date(shift.openedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })} · float ${fmt(shift.openingFloat)}`}
        title={`Counter billing`}
        description={`Signed in as ${cashierName}. Totals shown in the basket are estimates; the server prices and confirms every sale.`}
        actions={
          <>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowHeld(true)}>
              <Icon name="receipt" className="h-4 w-4" /> Held baskets{heldPayloadCount > 0 ? ` (${heldPayloadCount})` : ""}
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => { setShowClose(true); setCloseResult(null); }}>
              Close shift
            </button>
            <Link href={`/app/${slug}/invoices`} className="btn btn-ghost btn-sm">Invoices</Link>
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* ----------------------------------------------------------- catalogue */}
        <section aria-label="Catalogue">
          <div className="card p-4">
            <div className="flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-white px-3 py-2 focus-within:border-[var(--color-forest)]">
              <Icon name="barcode" className="h-5 w-5 shrink-0 text-ink-faint" />
              <input
                ref={searchRef}
                className="min-w-0 flex-1 border-none bg-transparent text-sm outline-none placeholder:text-[#9aa39c]"
                placeholder="Scan barcode or search item, SKU… (F2)"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addFromSearch();
                  }
                }}
                aria-label="Search or scan items"
                autoComplete="off"
              />
              {search ? (
                <button type="button" className="rounded-lg p-1 text-ink-faint hover:text-ink" onClick={() => setSearch("")} aria-label="Clear search">
                  <Icon name="close" className="h-4 w-4" />
                </button>
              ) : null}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Categories">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={category === cat}
                    onClick={() => setCategory(cat)}
                    className={`rounded-full px-3 py-1 text-[0.76rem] font-semibold transition ${
                      category === cat ? "bg-[var(--primary)] text-white" : "border border-[var(--border)] bg-[var(--surface)] text-ink-soft hover:border-[var(--border-strong)]"
                    }`}
                  >
                    {cat === "Favourites" ? "★ Favourites" : cat}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
                <button
                  type="button"
                  onClick={() => changeViewMode("grid")}
                  aria-pressed={viewMode === "grid"}
                  aria-label="Grid view"
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${viewMode === "grid" ? "bg-[var(--surface)] text-ink shadow-sm" : "text-ink-faint"}`}
                >
                  <Icon name="grid" className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => changeViewMode("list")}
                  aria-pressed={viewMode === "list"}
                  aria-label="List view"
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${viewMode === "list" ? "bg-[var(--surface)] text-ink shadow-sm" : "text-ink-faint"}`}
                >
                  <Icon name="list" className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {tiles.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface-2)] px-6 py-10 text-center">
              <p className="font-display text-xl">Nothing matches “{search}”</p>
              <p className="mt-2 text-sm text-ink-faint">Try a different name or SKU, or add the item to the catalogue first.</p>
            </div>
          ) : viewMode === "list" ? (
            <div className="card mt-4 overflow-hidden">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th className="w-8" />
                      <th>Item</th>
                      <th className="text-right">Price</th>
                      <th className="text-right">Stock</th>
                      <th className="w-20" />
                    </tr>
                  </thead>
                  <tbody>
                    {tiles.map((v) => {
                      const available = D(v.available);
                      const inCart = lines.find((l) => l.variantId === v.id);
                      const disabled = v.trackStock && available.lte(inCart ? D(inCart.quantity) : 0);
                      const isFav = favIds.includes(v.id);
                      return (
                        <tr key={v.id}>
                          <td>
                            <button
                              type="button"
                              onClick={() => toggleFavItem(v.id)}
                              aria-label={isFav ? `Unpin ${v.itemName}` : `Pin ${v.itemName}`}
                              className={`p-1 ${isFav ? "text-[var(--color-amber)]" : "text-ink-faint hover:text-ink"}`}
                            >
                              <Icon name="star" className="h-4 w-4" />
                            </button>
                          </td>
                          <td>
                            <span className="font-semibold text-ink">{v.itemName}{v.variantName && v.variantName !== "Default" ? ` · ${v.variantName}` : ""}</span>
                            <span className="block text-[0.7rem] text-ink-faint">{v.sku} · {v.category} · {v.taxKind === "gst" ? v.taxName : "No GST"}</span>
                          </td>
                          <td className="num text-right font-semibold">{fmt(v.salePrice)}</td>
                          <td className="text-right text-xs text-ink-faint">
                            {!v.trackStock ? "Service" : available.lte(0) ? <span className="text-[var(--color-danger)] font-semibold">Out</span> : `${qtyText(available)} ${v.unitCode}`}
                          </td>
                          <td className="text-right">
                            <button type="button" disabled={disabled} onClick={() => addVariant(v)} className="btn btn-primary btn-sm">
                              {inCart ? `+1 (${formatQty(inCart.quantity)})` : "Add"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 2xl:grid-cols-4">
              {tiles.map((v) => {
                const available = D(v.available);
                const inCart = variantById.get(v.id)?.id ? lines.find((l) => l.variantId === v.id) : undefined;
                const disabled = v.trackStock && available.lte(inCart ? D(inCart.quantity) : 0);
                const low = v.trackStock && D(v.reorderLevel).gt(0) && available.lte(v.reorderLevel);
                const isFav = favIds.includes(v.id);
                return (
                  <div key={v.id} className="relative flex flex-col">
                    <button
                      type="button"
                      onClick={() => addVariant(v)}
                      disabled={disabled}
                      title={disabled ? "No sellable stock left in this branch" : `Add ${v.itemName}`}
                      className="group flex flex-1 flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left shadow-[var(--shadow-card)] transition hover:-translate-y-0.5 hover:border-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0"
                    >
                      <div className="flex w-full items-start justify-between gap-2 pr-6">
                        <span className="text-[0.86rem] font-semibold leading-snug text-ink">{v.itemName}{v.variantName && v.variantName !== "Default" ? ` · ${v.variantName}` : ""}</span>
                        {inCart ? <span className="chip chip-lime">{formatQty(inCart.quantity)}</span> : null}
                      </div>
                      <span className="mt-0.5 block text-[0.68rem] text-ink-faint">{v.sku} · {v.category}</span>
                      <div className="mt-3 flex w-full items-end justify-between gap-2">
                        <span className="num text-[1.02rem] font-semibold text-ink">{fmt(v.salePrice)}</span>
                        <span className="text-right text-[0.66rem] leading-tight text-ink-faint">
                          {v.taxKind === "gst" ? v.taxName : v.taxKind === "exempt" ? "Exempt" : v.taxKind === "nil" ? "Nil rated" : "Non-GST"}
                          <br />{pricesIncludeTax ? "incl." : "plus tax"}
                        </span>
                      </div>
                      <span className={`mt-2 block text-[0.68rem] ${disabled ? "font-semibold text-[var(--color-danger)]" : low ? "text-[var(--color-amber)]" : "text-ink-faint"}`}>
                        {!v.trackStock
                          ? v.itemType === "service" ? "Service · no stock" : "Stock not tracked"
                          : available.lte(0)
                            ? "Out of stock"
                            : `${qtyText(available)} ${v.unitCode} sellable${low ? " · low" : ""}`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavItem(v.id);
                      }}
                      aria-label={isFav ? `Unpin ${v.itemName}` : `Pin ${v.itemName}`}
                      title={isFav ? "Remove from favourites" : "Pin to favourites"}
                      className={`absolute right-2 top-2 rounded-lg p-1 transition ${isFav ? "text-[var(--color-amber)]" : "text-ink-faint opacity-50 hover:opacity-100"}`}
                    >
                      <Icon name="star" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <p className="mt-4 text-[0.72rem] leading-relaxed text-ink-faint">
            Tap a tile or scan a barcode to add. Search matches barcode, SKU or name exactly; Enter adds the exact match
            or the only result. Sellable stock excludes reserved quantity; the server re-checks stock under a row lock
            when the sale completes.
          </p>
        </section>

        {/* -------------------------------------------------------------- basket */}
        <aside className="xl:sticky xl:top-24 xl:self-start" aria-label="Basket">
          <div className="card p-5">
            {step === "success" && success ? (
              <div>
                <div className="flex items-center gap-2">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--color-lime-soft)] text-[#3d5410]"><Icon name="check" className="h-5 w-5" /></span>
                  <div>
                    <h2 className="font-display text-2xl leading-tight text-ink">Sale complete</h2>
                    <p className="mono text-[0.78rem] text-ink-faint">{success.invoiceNumber}</p>
                  </div>
                </div>
                <dl className="mt-4 space-y-2 border-t border-[#efebe2] pt-3 text-sm">
                  <div className="flex justify-between gap-3"><dt className="text-ink-faint">Total</dt><dd className="num font-semibold">{fmt(success.total)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-ink-faint">Paid now</dt><dd className="num">{fmt(success.paid)}</dd></div>
                  {D(success.change).gt(0) ? <div className="flex justify-between gap-3"><dt className="text-ink-faint">Change returned</dt><dd className="num">{fmt(success.change)}</dd></div> : null}
                  {D(success.balance).gt("0.004") ? <div className="flex justify-between gap-3"><dt className="text-ink-faint">On credit (approved)</dt><dd className="num">{fmt(success.balance)}</dd></div> : null}
                  <div className="flex justify-between gap-3"><dt className="text-ink-faint">Document</dt><dd>{success.docType === "tax_invoice" ? "Tax invoice" : "Bill of supply"}</dd></div>
                </dl>
                {success.regulatoryStatus === "ManualReview" ? (
                  <Notice tone="warn" className="mt-3">B2B tax invoice: e-invoice/IRN is not generated by this release. Mark it for manual review.</Notice>
                ) : null}
                <div className="mt-4 grid gap-2">
                  <Link href={success.receiptUrl} className="btn btn-primary w-full" target="_blank">
                    <Icon name="print" className="h-4 w-4" /> View &amp; print receipt
                  </Link>
                  <button type="button" className="btn btn-outline w-full" onClick={() => { setStep("cart"); setSuccess(null); setError(null); searchRef.current?.focus(); }}>
                    New sale
                  </button>
                </div>
                <p className="hint mt-3">The receipt page offers A4 and 80 mm thermal layouts through your browser&apos;s print dialog.</p>
              </div>
            ) : step === "review" && quote && sim ? (
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl leading-tight text-ink">Review &amp; payment</h2>
                    <p className="text-[0.74rem] text-ink-faint">
                      {customer ? customer.name : "Walk-in customer"} · {quote.taxContext.documentType === "tax_invoice" ? (quote.taxContext.supplyType === "inter" ? "IGST" : "CGST + SGST") : "Bill of supply"}
                    </p>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setStep("cart"); setQuote(null); setTenders([]); setError(null); }} disabled={busy}>
                    Back
                  </button>
                </div>

                <ul className="mt-3 max-h-44 space-y-1.5 overflow-y-auto border-y border-[#efebe2] py-3 text-[0.8rem]">
                  {quote.lines.map((l) => (
                    <li key={l.clientLineId} className="flex justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink">{l.itemName}</span>
                        <span className="block text-[0.68rem] text-ink-faint">
                          {l.quantity} {l.unitCode} × {fmt(l.unitPrice)}
                          {D(l.allocatedDiscount).gt(0) ? ` · less discount ${fmt(l.allocatedDiscount)}` : ""}
                        </span>
                      </span>
                      <span className="num shrink-0 font-medium">{fmt(l.lineTotal)}</span>
                    </li>
                  ))}
                </ul>

                <dl className="mt-3 space-y-1.5 text-[0.82rem]">
                  <div className="flex justify-between gap-3"><dt className="text-ink-faint">Gross value</dt><dd className="num">{fmt(quote.totals.subtotal)}</dd></div>
                  {D(quote.totals.discountTotal).gt(0) ? <div className="flex justify-between gap-3"><dt className="text-ink-faint">Discount</dt><dd className="num">− {fmt(quote.totals.discountTotal)}</dd></div> : null}
                  <div className="flex justify-between gap-3"><dt className="text-ink-faint">Taxable value</dt><dd className="num">{fmt(quote.totals.taxableTotal)}</dd></div>
                  {D(quote.totals.exemptTotal).gt(0) ? <div className="flex justify-between gap-3"><dt className="text-ink-faint">Exempt / nil / non-GST</dt><dd className="num">{fmt(quote.totals.exemptTotal)}</dd></div> : null}
                  {quote.taxBreakdown.filter((t) => D(t.total).gt(0)).map((t) => (
                    <div key={`${t.taxName}-${t.ratePercent}`} className="flex justify-between gap-3 text-[0.76rem]">
                      <dt className="text-ink-faint">{t.taxName} · {D(t.igst).gt(0) ? "IGST" : "CGST + SGST"}</dt>
                      <dd className="num">{fmt(t.total)}</dd>
                    </div>
                  ))}
                  {D(quote.totals.roundingAdjustment).gt(0) || D(quote.totals.roundingAdjustment).lt(0) ? (
                    <div className="flex justify-between gap-3"><dt className="text-ink-faint">Rounding</dt><dd className="num">{fmt(quote.totals.roundingAdjustment)}</dd></div>
                  ) : null}
                  <div className="flex items-baseline justify-between gap-3 border-t border-[#e4dfd3] pt-2">
                    <dt className="font-semibold text-ink">Total due</dt>
                    <dd className="num font-display text-2xl font-semibold">{fmt(quote.totals.grandTotal)}</dd>
                  </div>
                </dl>

                {quote.warnings.length > 0 ? (
                  <div className="alert alert-warn mt-3">{quote.warnings.map((w) => <p key={w}>• {w}</p>)}</div>
                ) : null}

                <div className="mt-4">
                  <p className="label">Tenders — manually recorded</p>
                  <div className="space-y-2">
                    {tenders.map((t, index) => (
                      <div key={t.key} className="grid grid-cols-[92px_1fr_auto] gap-2">
                        <select
                          className="field field-sm"
                          value={t.method}
                          aria-label="Tender method"
                          onChange={(e) => setTenders((prev) => prev.map((row) => (row.key === t.key ? { ...row, method: e.target.value as Tender["method"] } : row)))}
                        >
                          <option value="cash">Cash</option>
                          <option value="upi">UPI</option>
                          <option value="card">Card</option>
                          <option value="bank">Bank</option>
                        </select>
                        <input
                          className="field field-sm mono"
                          inputMode="decimal"
                          value={t.amount}
                          aria-label="Tender amount"
                          placeholder="Amount"
                          onChange={(e) => setTenders((prev) => prev.map((row) => (row.key === t.key ? { ...row, amount: e.target.value } : row)))}
                        />
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm px-2"
                          aria-label="Remove tender"
                          onClick={() => setTenders((prev) => prev.filter((row) => row.key !== t.key))}
                          disabled={tenders.length === 1}
                        >
                          <Icon name="close" className="h-4 w-4" />
                        </button>
                        {t.method !== "cash" ? (
                          <input
                            className="field field-sm col-span-3"
                            value={t.reference}
                            aria-label="Payment reference"
                            placeholder="Reference (UPI ref, card slip no., transfer note) — optional"
                            onChange={(e) => setTenders((prev) => prev.map((row) => (row.key === t.key ? { ...row, reference: e.target.value } : row)))}
                          />
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm mt-2 px-0"
                    onClick={() => setTenders((prev) => [...prev, { key: newOperationId(), method: "upi", amount: "", reference: "" }])}
                    disabled={tenders.length >= 6 || busy}
                  >
                    <Icon name="plus" className="h-4 w-4" /> Add tender
                  </button>

                  <dl className="mt-3 space-y-1 rounded-xl bg-[#fbf8f1] p-3 text-[0.8rem]">
                    <div className="flex justify-between gap-3"><dt className="text-ink-faint">Tendered / applied</dt><dd className="num">{fmt(sim.applied)}</dd></div>
                    {sim.change.gt(0) ? <div className="flex justify-between gap-3"><dt className="text-ink-faint">Change to return (cash)</dt><dd className="num">{fmt(sim.change)}</dd></div> : null}
                    <div className="flex justify-between gap-3 font-medium"><dt>{sim.balance.gt("0.005") ? "Balance on credit" : "Balance"}</dt><dd className="num">{fmt(sim.balance.lt(0) ? "0" : sim.balance)}</dd></div>
                    {sim.overNonCash ? <p className="text-[0.74rem] text-[var(--color-danger)]">A UPI/card/bank tender exceeds what is due. Reduce it or add the excess as cash.</p> : null}
                  </dl>

                  {needsCredit ? (
                    <div className="mt-3 rounded-xl border border-[var(--color-line)] p-3 text-[0.8rem]">
                      {!customer ? (
                        <p className="text-[var(--color-amber)]">Walk-in buyers must pay in full. Pick a customer in the basket to put the balance on credit.</p>
                      ) : !canCredit ? (
                        <p className="text-[var(--color-amber)]">This sale leaves {fmt(sim.balance)} unpaid. Your role cannot approve credit; a manager, accountant or owner must complete it.</p>
                      ) : (
                        <>
                          <label className="flex items-start gap-2.5">
                            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-forest)]" checked={creditApproved} onChange={(e) => setCreditApproved(e.target.checked)} />
                            <span>
                              Approve credit of <strong>{fmt(sim.balance)}</strong> on {customer.name}&apos;s account.
                              <span className="mt-0.5 block text-[0.72rem] text-ink-faint">Credit limit {fmt(customer.creditLimit)}. The server checks existing dues and limit before posting.</span>
                            </span>
                          </label>
                        </>
                      )}
                    </div>
                  ) : null}
                </div>

                {error ? <div className="alert alert-error mt-3" role="alert">{error}</div> : null}

                <button type="button" className="btn btn-primary mt-4 w-full py-3 text-[0.95rem]" onClick={completeSale} disabled={busy || Boolean(blockedReason)}>
                  {busy ? "Completing sale…" : `Complete sale · ${fmt(quote.totals.grandTotal)}`}
                </button>
                {blockedReason && !busy ? <p className="hint mt-2">{blockedReason}</p> : null}
                <p className="hint mt-2">
                  One server transaction issues the number, posts revenue, tax, COGS and stock, records the tender and
                  stores the result against operation <span className="mono">{opKey.slice(0, 8)}…</span>. Retrying is safe.
                </p>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl leading-tight text-ink">Basket</h2>
                    <p className="text-[0.74rem] text-ink-faint">{cartCount.gt(0) ? `${formatQty(cartCount)} item${D(cartCount).eq(1) ? "" : "s"}` : "Empty"}{lines.length > 0 ? " · estimates only" : ""}</p>
                  </div>
                  {lines.length > 0 ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={clearCart} disabled={busy}>
                      Clear
                    </button>
                  ) : null}
                </div>

                <div className="mt-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="label mb-0" htmlFor="pos-customer">Customer</label>
                    <button
                      type="button"
                      className="text-[0.7rem] font-semibold text-[var(--primary)] hover:underline"
                      onClick={() => {
                        setQcError(null);
                        setShowQuickCustomer((v) => !v);
                      }}
                    >
                      {showQuickCustomer ? "Cancel" : "+ Quick add"}
                    </button>
                  </div>
                  {showQuickCustomer ? (
                    <form onSubmit={submitQuickCustomer} className="mt-2 space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                      <input
                        className="field field-sm"
                        placeholder="Customer name *"
                        value={qcName}
                        onChange={(e) => setQcName(e.target.value)}
                        required
                      />
                      <input
                        className="field field-sm"
                        placeholder="Phone (optional)"
                        value={qcPhone}
                        onChange={(e) => setQcPhone(e.target.value)}
                      />
                      {qcError ? <p className="text-xs text-[var(--color-danger)]">{qcError}</p> : null}
                      <button type="submit" disabled={qcBusy} className="btn btn-primary btn-sm w-full">
                        {qcBusy ? "Saving…" : "Save & select customer"}
                      </button>
                    </form>
                  ) : null}
                  <select
                    id="pos-customer"
                    className="field mt-1.5"
                    value={customerId}
                    onChange={(e) => { setCustomerId(e.target.value); setCreditApproved(false); }}
                    disabled={busy}
                  >
                    <option value="">Walk-in customer (must pay in full)</option>
                    {customerList.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}{c.gstin ? ` · ${c.gstin}` : ""}</option>
                    ))}
                  </select>
                  {customer ? (
                    <p className="hint mt-1.5">
                      {customer.gstin ? `GSTIN ${customer.gstin} · ` : "B2C · "}
                      Place of supply {customer.stateCode ?? "seller state"}. Credit limit {fmt(customer.creditLimit)}.
                    </p>
                  ) : null}
                </div>

                {lines.length === 0 ? (
                  <div className="mt-5 rounded-2xl border border-dashed border-[var(--color-line)] bg-[#fbf8f1] px-4 py-8 text-center">
                    <p className="text-sm font-medium text-ink">Basket is empty</p>
                    <p className="mt-1.5 text-[0.78rem] leading-relaxed text-ink-faint">
                      Scan a barcode or tap a product tile. A sale can mix products and services; only stock-tracked
                      products move inventory.
                    </p>
                  </div>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {lines.map((line) => {
                      const qty = DEC6.test(line.quantity) ? D(line.quantity) : D(0);
                      const over = line.trackStock && qty.gt(D(line.available));
                      return (
                        <li key={line.key} className="rounded-xl border border-[var(--color-line)] bg-white p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[0.86rem] font-semibold text-ink">{line.itemName}</p>
                              <p className="text-[0.68rem] text-ink-faint">{line.sku} · {line.taxKind === "gst" ? line.taxName : "No GST"} · {fmt(line.price)}/{line.unitCode.toLowerCase() === "pcs" ? "pc" : line.unitCode.toLowerCase()}</p>
                            </div>
                            <button type="button" className="rounded-lg p-1 text-ink-faint hover:text-[var(--color-danger)]" onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))} aria-label={`Remove ${line.itemName}`}>
                              <Icon name="close" className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="mt-2.5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <button type="button" className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--color-line)] text-ink hover:bg-[#f7f4ed]" onClick={() => stepQty(line, -1)} aria-label={`Decrease ${line.itemName}`}>
                                <Icon name="minus" className="h-4 w-4" />
                              </button>
                              <input
                                className="field mono h-9 w-[74px] px-2 text-center"
                                inputMode="decimal"
                                value={line.quantity}
                                aria-label={`Quantity for ${line.itemName}`}
                                onChange={(e) => setLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, quantity: e.target.value } : l)))}
                              />
                              <button type="button" className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--color-line)] text-ink hover:bg-[#f7f4ed]" onClick={() => stepQty(line, 1)} aria-label={`Increase ${line.itemName}`}>
                                <Icon name="plus" className="h-4 w-4" />
                              </button>
                              <span className="text-[0.7rem] text-ink-faint">{line.unitCode}</span>
                            </div>
                            <span className="num text-[0.9rem] font-semibold">{fmt(qty.times(line.price))}</span>
                          </div>
                          {over ? (
                            <p className="mt-1.5 text-[0.72rem] text-[var(--color-danger)]">
                              Only {qtyText(line.available)} {line.unitCode} is sellable; the server will refuse this quantity.
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {lines.length > 0 ? (
                  <>
                    <div className="mt-4 rounded-xl border border-[var(--color-line)]">
                      <button type="button" className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-medium" onClick={() => setShowDiscount((v) => !v)} aria-expanded={showDiscount}>
                        <span>Discount {discountKind !== "none" && discountValue ? <span className="ml-1 chip chip-lime">{discountKind === "percent" ? `${discountValue}%` : fmt(discountValue)}</span> : <span className="ml-1 text-[0.72rem] text-ink-faint">none</span>}</span>
                        <Icon name={showDiscount ? "close" : "plus"} className="h-4 w-4 text-ink-faint" />
                      </button>
                      {showDiscount ? (
                        <div className="grid gap-2.5 border-t border-[var(--color-line)] p-3 sm:grid-cols-3">
                          <div>
                            <label className="label" htmlFor="pos-dkind">Type</label>
                            <select id="pos-dkind" className="field field-sm" value={discountKind} onChange={(e) => setDiscountKind(e.target.value as "none" | "percent" | "amount")}>
                              <option value="none">No discount</option>
                              <option value="percent">Percent</option>
                              <option value="amount">Amount</option>
                            </select>
                          </div>
                          <div>
                            <label className="label" htmlFor="pos-dvalue">Value</label>
                            <input id="pos-dvalue" className="field field-sm mono" inputMode="decimal" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} disabled={discountKind === "none"} placeholder={discountKind === "percent" ? "10" : "100.00"} />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="label" htmlFor="pos-dreason">Reason (required)</label>
                            <input id="pos-dreason" className="field field-sm" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} disabled={discountKind === "none"} maxLength={200} placeholder="e.g. Festival combo offer" />
                          </div>
                          <p className="hint sm:col-span-3">
                            Discounts need a reason. Above {discountThreshold}% of the bill needs a user with override rights;{" "}
                            {canOverrideDiscount ? "your role can approve it." : "your role cannot approve it."}
                          </p>
                        </div>
                      ) : null}
                    </div>

                    <dl className="mt-4 space-y-1.5 text-[0.82rem]">
                      <div className="flex justify-between gap-3"><dt className="text-ink-faint">Goods value (before tax)</dt><dd className="num">{fmt(estimate.gross)}</dd></div>
                      {estimate.discount.gt(0) ? <div className="flex justify-between gap-3"><dt className="text-ink-faint">Discount estimate</dt><dd className="num">− {fmt(estimate.discount)}</dd></div> : null}
                      <div className="flex justify-between gap-3"><dt className="text-ink-faint">{pricesIncludeTax ? "GST (inside price)" : "GST estimate"}</dt><dd className="num">{pricesIncludeTax ? "included" : fmt(estimate.tax)}</dd></div>
                      <div className="flex items-baseline justify-between gap-3 border-t border-[#e4dfd3] pt-2">
                        <dt className="font-semibold text-ink">Estimated total</dt>
                        <dd className="num font-display text-2xl font-semibold">{fmt(estimate.total)}</dd>
                      </div>
                    </dl>
                    <p className="hint mt-1.5">
                      Estimate only. Press <strong>Charge</strong> to have the server calculate the firm total, discount
                      allocation and GST.
                    </p>
                  </>
                ) : null}

                {error ? <div className="alert alert-error mt-3" role="alert">{error}</div> : null}
                {notice ? <div className="alert alert-info mt-3">{notice}</div> : null}

                <div className="mt-4 grid gap-2">
                  <button type="button" className="btn btn-primary w-full py-3 text-[0.95rem]" onClick={charge} disabled={busy || lines.length === 0 || !online}>
                    {busy ? "Pricing on the server…" : lines.length === 0 ? "Charge" : `Charge · ${fmt(estimate.total)} estimate`}
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" className="btn btn-outline" onClick={holdCart} disabled={busy || lines.length === 0 || !online}>
                      Hold basket
                    </button>
                    <button type="button" className="btn btn-outline" onClick={() => { setShowDiscount(false); setLines([]); setError(null); setNotice(null); }} disabled={busy || lines.length === 0}>
                      Clear
                    </button>
                  </div>
                </div>
                <p className="hint mt-2">
                  {online
                    ? "Cash over-tender is returned as change. UPI/card/bank tenders cannot exceed the amount due. Walk-in bills must be paid in full."
                    : "Offline: charging and holding are disabled. Nothing is queued on this device."}
                </p>
              </div>
            )}
          </div>

          <div className="mt-3 rounded-2xl border border-[var(--color-line)] bg-white/70 p-4 text-[0.74rem] leading-relaxed text-ink-faint">
            <p className="font-semibold text-ink-soft">How this counter works</p>
            <p className="mt-1">
              {gstRegistered ? (pricesIncludeTax ? "Prices include GST; tax is extracted from each price. " : "Prices exclude GST; tax is added on each line. ") : "No GSTIN on record: bills of supply are issued without GST. "}
              The server applies the place of supply per customer. Stock is deducted under a row lock at the locked average
              cost. No totals are stored on this device.
            </p>
          </div>
        </aside>
      </div>

      {/* ------------------------------------------------------------- modals */}
      {showHeld ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 backdrop-blur-sm sm:items-center">
          <div className="card max-h-[85vh] w-full max-w-lg overflow-y-auto p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl text-ink">Held baskets</h2>
                <p className="text-[0.76rem] text-ink-faint">Baskets are saved on the server for this branch, with no number or payment. Restoring consumes the held basket.</p>
              </div>
              <button type="button" className="rounded-lg p-1.5 text-ink-faint hover:text-ink" onClick={() => setShowHeld(false)} aria-label="Close held baskets">
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>
            {heldCarts.length === 0 ? (
              <p className="mt-5 rounded-xl border border-dashed border-[var(--color-line)] px-4 py-8 text-center text-sm text-ink-faint">
                No held baskets right now. Use “Hold basket” while a customer runs to the car.
              </p>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {heldCarts.map((cart) => (
                  <li key={cart.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-line)] bg-white p-3">
                    <div>
                      <p className="text-sm font-semibold text-ink">{cart.label}</p>
                      <p className="text-[0.7rem] text-ink-faint">
                        Held {new Date(cart.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })} · expires within 8 hours of holding
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => restoreCart(cart.id)} disabled={busy}>
                        Restore
                      </button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => discardHeld(cart.id)} disabled={busy}>
                        Discard
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      {showClose ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 backdrop-blur-sm sm:items-center">
          <div className="card w-full max-w-md p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl text-ink">Close shift</h2>
                <p className="text-[0.76rem] text-ink-faint">{shift.registerName} · opened {new Date(shift.openedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
              </div>
              <button type="button" className="rounded-lg p-1.5 text-ink-faint hover:text-ink" onClick={() => setShowClose(false)} aria-label="Close dialog">
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>

            {closeResult ? (
              <div className="mt-4">
                <div className={`alert ${D(closeResult.difference).eq(0) ? "alert-ok" : "alert-warn"}`}>
                  Drawer counted and shift closed. Expected {fmt(closeResult.expectedCash)}, counted {fmt(closeResult.countedCash)}, difference {fmt(closeResult.difference)}. This is recorded in the audit trail.
                </div>
                <button type="button" className="btn btn-primary mt-4 w-full" onClick={() => { setShowClose(false); setCloseResult(null); setCountedCash(""); setCloseNotes(""); router.refresh(); }}>
                  Start a new shift
                </button>
              </div>
            ) : (
              <>
                <Notice tone="info" className="mt-4">
                  Enter your blind cash count. The server computes expected cash from the opening float plus posted cash
                  receipts less cash refunds on this shift; UPI, card and bank totals are reported separately and are
                  not part of the drawer.
                </Notice>
                {lines.length > 0 ? (
                  <Notice tone="warn" className="mt-3">You still have items in the basket. They will not be billed by closing the shift, but hold or clear them first if a customer is waiting.</Notice>
                ) : null}
                <div className="mt-4 space-y-3">
                  <div>
                    <label className="label" htmlFor="close-cash">Counted cash in drawer</label>
                    <input id="close-cash" className="field mono" inputMode="decimal" value={countedCash} onChange={(e) => setCountedCash(e.target.value)} placeholder="0.00" />
                  </div>
                  <div>
                    <label className="label" htmlFor="close-notes">Notes (optional)</label>
                    <input id="close-notes" className="field" value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)} maxLength={240} placeholder="e.g. ₹20 short, change error explained" />
                  </div>
                </div>
                {error ? <div className="alert alert-error mt-3" role="alert">{error}</div> : null}
                <div className="mt-4 flex gap-2">
                  <button type="button" className="btn btn-primary flex-1" onClick={closeShiftSubmit} disabled={busy}>
                    {busy ? "Closing…" : "Close shift & record count"}
                  </button>
                  <button type="button" className="btn btn-outline" onClick={() => setShowClose(false)} disabled={busy}>
                    Cancel
                  </button>
                </div>
                <p className="hint mt-2">A closed shift is immutable. Discrepancies are not corrected by editing the shift; record a cash adjustment or note instead.</p>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
