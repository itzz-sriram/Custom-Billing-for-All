import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Help & limits" };

const LIMITS: [string, string][] = [
  ["Offline billing", "Not enabled in this release. The installable app caches a shell and an offline notice only; every sale needs a server round-trip. No queue is stored on the device and nothing is claimed to be saved offline."],
  ["E-invoicing, IRN & e-way bills", "Not wired to the IRP or GSTN. B2B tax invoices are flagged 'manual review' for regulatory status. No IRN, QR or acknowledgement is ever fabricated. GSTR summaries, HSN aggregation and filing exports are not included."],
  ["Tax packs outside India", "Onboarding only accepts India today. Other countries need a separate reviewed tax pack; generic billing without GST is available inside India by leaving GSTIN blank."],
  ["Number series & registrations", "One primary GST registration per tenant, with series per document type and fiscal year. State-wise series, multiple registrations on one invoice, and branch-specific series are later work."],
  ["Returns & refunds", "Returns are created from an issued invoice with original price/tax/cost snapshots. Restock or non-restock dispositions are recorded; quarantine/damaged stock is not moved into a separate warehouse bucket and serial/lot tracking is not in this release. Refunds are recorded as manually settled (cash/bank); a gateway-driven refund and its failure states are not implemented."],
  ["Payments", "Tenders are recorded as manually confirmed receipts (cash, UPI, card, bank). There is no live payment gateway: screenshots, QR codes and redirects never confirm money. Gateway integration, callbacks and settlement reconciliation are deferred."],
  ["Stock", "Weighted-average cost only; FIFO is not offered. Reservations exist in the table but no reservation workflow is exposed. Transfers, stock counts and batch/expiry/serial tracking are deferred. Negative stock is denied."],
  ["Staff & roles", "Tested role templates are applied at onboarding. Email invitations, custom roles and per-user allow/deny overrides are not editable in the UI yet. Roles and permissions shown in Settings are what the server enforces."],
  ["Branch access", "All members of a business can access all of its branches; per-branch membership restrictions are deferred. Documents are branch-scoped, and switching branches changes the lists and the counter."],
  ["Expenses, bank reconciliation, cash flow", "The chart includes expense accounts and journals support them, but there is no expense-entry screen, statement import, bank reconciliation or cash-flow statement in this release. The profit & loss and trial balance are computed from posted journals only."],
  ["Row-level security", "Tenant isolation is enforced in every service query and guarded by permission checks and tests, not yet by PostgreSQL RLS policies. Database roles/RLS are the next hardening step before a multi-tenant production launch."],
  ["Exports & integrations", "Invoice CSV export exists (role-gated, formula-injection safe). Scoped API keys, signed webhooks, import staging and async export jobs are not exposed yet; outbox events are queued but no delivery worker is enabled."],
  ["Documents", "Receipts and invoices print from server-rendered HTML/CSS: A4 and 80 mm thermal layouts via the browser print dialog (save as PDF works). Server-side PDF rendering, A5 presets, labels and direct printer/drawer control are not included."],
];

export default function HelpPage() {
  return (
    <div className="paper-grain min-h-screen">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-5 py-6 sm:px-8">
        <Link href="/" className="font-display text-lg font-semibold text-ink">Universal Billing</Link>
        <div className="flex items-center gap-3 text-sm">
          <Link href="/login" className="link">Sign in</Link>
          <Link href="/register" className="btn btn-primary btn-sm">Start free</Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl px-5 pb-20 sm:px-8">
        <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">Help, shortcuts and honest limits</p>
        <h1 className="mt-1 font-display text-4xl leading-tight text-ink">What this release does — and what it doesn&apos;t.</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">
          Universal Billing is a working vertical slice: authentication, tenants, catalogue, GST pricing, counter
          POS, invoices, credit notes, stock ledger, purchases, payments and double-entry books are implemented end
          to end. The list below is deliberately blunt so no one relies on a capability that is not there.
        </p>

        <section className="card mt-8 p-6">
          <h2 className="font-display text-2xl text-ink">Counter workflow</h2>
          <ol className="mt-3 space-y-2 text-sm leading-relaxed text-ink-soft">
            <li><strong>1.</strong> Open a shift on the register (opening float). One open shift per register, enforced by the database.</li>
            <li><strong>2.</strong> Search or scan; Enter adds an exact barcode/SKU match, or the only filtered item. Tap a tile to add one unit.</li>
            <li><strong>3.</strong> Pick a customer for credit or B2B. Walk-in is the default and must pay in full.</li>
            <li><strong>4.</strong> Charge: the server prices the basket (discounts, inclusive/exclusive GST, place of supply) and returns a 15-minute quote.</li>
            <li><strong>5.</strong> Tender cash, UPI, card or bank — split as needed. Change is computed on cash only; non-cash over-tenders are rejected.</li>
            <li><strong>6.</strong> Complete sale: the same transaction issues the number, writes the invoice, posts journals, moves stock and stores the response under your operation key. Retry safely — you get the same invoice.</li>
            <li><strong>7.</strong> Close the shift with a blind cash count. The expected drawer comes from posted cash movements, and the difference is recorded, not hidden.</li>
          </ol>
          <p className="hint mt-3">Cash: to use the keyboard only, Tab through tiles, type quantity, Enter to apply. Escape closes panels. F2 focuses the search box.</p>
        </section>

        <section className="mt-8">
          <h2 className="font-display text-2xl text-ink">Limits and deferred scope</h2>
          <div className="mt-4 space-y-3">
            {LIMITS.map(([title, body]) => (
              <div key={title} className="card-flat p-5">
                <h3 className="text-sm font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 text-[0.84rem] leading-relaxed text-ink-soft">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="card mt-8 p-6">
          <h2 className="font-display text-2xl text-ink">Install as an app</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            Universal Billing ships a web manifest and a shell service worker, so supporting browsers can install
            it to the home screen or desktop. Installability depends on the browser and requires HTTPS.
          </p>
          <ul className="mt-3 space-y-1.5 text-sm text-ink-soft">
            <li>• Chrome / Edge on desktop: use the install icon in the address bar, or menu → “Install Universal Billing”.</li>
            <li>• Android Chrome: menu → “Add to Home screen”.</li>
            <li>• iPhone Safari: Share → “Add to Home Screen”.</li>
            <li>• Even when installed, billing requires a connection in this release. Do not plan offline sales around it.</li>
          </ul>
        </section>

        <section className="card mt-8 p-6">
          <h2 className="font-display text-2xl text-ink">Demo access (fictional data)</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            The demo tenancies <span className="mono">demo-retail</span> and <span className="mono">demo-foods</span>{" "}
            are pre-loaded with stock, sales, returns, a purchase cycle and a draft invoice. Every demo login uses the
            password <code className="mono">Demo@2025</code>. Demo GSTINs are structurally valid but fictional, and a
            demo WhatsApp number is never used. Platform admin can view aggregate tenant health but not tenant invoices.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/login" className="btn btn-primary btn-sm">Open sign in</Link>
            <Link href="/register" className="btn btn-outline btn-sm">Create a new business</Link>
          </div>
        </section>

        <section className="mt-8 rounded-2xl border border-[var(--color-line)] bg-white/70 p-6 text-[0.8rem] leading-relaxed text-ink-soft">
          <h2 className="font-display text-xl text-ink">Not professional advice</h2>
          <p className="mt-2">
            Tax rates, HSN/SAC classification, invoice wording, inclusive/exclusive treatment, place-of-supply rules
            and accounting policies depend on your facts and change with law. This software applies the rules you
            configure and labels its outputs; it is not an audit, a filing, or a substitute for a qualified
            accountant or tax professional. Have a professional review your setup before relying on it for
            compliance. Management reports are unaudited and may exclude costs (for example service delivery cost)
            as noted in the report.
          </p>
        </section>
      </main>
    </div>
  );
}
