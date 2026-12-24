import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { Icon } from "@/components/icons";
import { MODULES, PLANS, TEMPLATES, MODULE_CODES } from "@/lib/features";

export const metadata: Metadata = {
  title: { absolute: "Universal Billing — every counter, one ledger" },
};

const CAPABILITIES = [
  {
    icon: "receipt",
    title: "GST invoices that behave",
    body: "Tax invoices and bills of supply with CGST/SGST or IGST decided from supply facts, not a settings guess. Inclusive or exclusive pricing, per-line snapshots, credit notes that reference the original.",
    points: ["Tax invoice or bill of supply automatically", "Place of supply from branch + customer state", "Immutable issued invoices, credit-note corrections"],
  },
  {
    icon: "store",
    title: "A counter that keeps up",
    body: "Search, scan or tap. Shift float, split tenders, change that is never counted as revenue, cash drawers that reconcile from the ledger, not from memory.",
    points: ["Barcode and SKU entry", "Cash + UPI split with change", "Server-signed totals, exactly-once finalise"],
  },
  {
    icon: "layers",
    title: "Stock that agrees with itself",
    body: "Every sale, return and write-off is an immutable movement. Weighted-average cost drives inventory value and COGS. Negative stock is denied by default.",
    points: ["On-hand, reserved and available", "Goods receipts before supplier bills", "Stock ledger = balance, tested"],
  },
  {
    icon: "bank",
    title: "Books that balance by construction",
    body: "Not invoices minus expenses. Each sale, receipt, refund, goods receipt and supplier bill posts a balanced journal inside the same transaction, guarded at commit.",
    points: ["Trial balance difference always zero", "AR reconciles to customer dues", "Period locks stop back-dated posts"],
  },
];

export default function LandingPage() {
  return (
    <div className="paper-grain min-h-screen">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <Image src="/icon.svg" width={36} height={36} alt="" className="rounded-xl" priority />
          <span className="font-display text-lg font-semibold tracking-tight text-ink">Universal Billing</span>
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-ink-soft md:flex" aria-label="Landing">
          <a href="#capabilities" className="hover:text-ink">What it does</a>
          <a href="#templates" className="hover:text-ink">For your business</a>
          <a href="#books" className="hover:text-ink">The books</a>
          <a href="#pricing" className="hover:text-ink">Pricing</a>
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/login" className="btn btn-ghost btn-sm">Sign in</Link>
          <Link href="/register" className="btn btn-primary btn-sm">Start free</Link>
        </div>
      </header>

      <main>
        {/* hero */}
        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 pb-16 pt-6 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:pb-24">
          <div className="fade-up">
            <span className="chip chip-lime">India-first GST billing · stock · double-entry books</span>
            <h1 className="mt-5 font-display text-[2.9rem] leading-[0.97] tracking-[-0.02em] text-ink sm:text-6xl lg:text-[4.2rem]">
              Every counter.
              <br />
              <span className="text-[var(--color-forest-2)]">One ledger.</span>
            </h1>
            <p className="mt-5 max-w-xl text-[1.02rem] leading-relaxed text-ink-soft">
              A billing workspace for Indian shops, kitchens and service businesses: a fast counter POS, GST
              invoices and credit notes, a stock ledger you can defend, and a real double-entry ledger underneath
              — all for one business, or many, kept strictly apart.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/register" className="btn btn-primary px-5 py-2.5">
                Create your business <Icon name="arrow" className="h-4 w-4" />
              </Link>
              <Link href="/login" className="btn btn-outline px-5 py-2.5">
                Open the demo workspace
              </Link>
            </div>
            <dl className="mt-9 grid max-w-xl grid-cols-1 gap-4 border-t border-[var(--color-line)] pt-6 sm:grid-cols-3">
              {[
                ["Server-confirmed", "The browser never decides a price, a tax or a total."],
                ["Exactly-once", "Retries replay the original invoice instead of duplicating it."],
                ["Honest limits", "No fake IRN, no offline claims, no invented tax rates."],
              ].map(([title, body]) => (
                <div key={title}>
                  <dt className="text-sm font-semibold text-ink">{title}</dt>
                  <dd className="mt-1 text-[0.78rem] leading-relaxed text-ink-faint">{body}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="relative mx-auto w-full max-w-sm fade-up lg:max-w-[380px]">
            <div className="absolute -left-8 top-10 z-10 hidden -rotate-[7deg] rounded-xl border border-[var(--color-line)] bg-white px-3 py-2 text-[0.7rem] leading-tight shadow-[0_18px_35px_-20px_rgba(20,33,27,0.5)] sm:block">
              <span className="font-semibold text-ink">Trial balance</span>
              <br />
              difference <span className="num font-semibold text-[#1c6b47]">₹0.00</span>
            </div>
            <div className="relative rotate-[1.5deg] overflow-hidden rounded-[1.2rem] border border-[var(--color-line)] bg-white shadow-[0_45px_90px_-45px_rgba(20,33,27,0.6)]">
              <div className="bg-[var(--color-forest)] px-5 py-4 text-white">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-lg leading-tight">Aran Retail &amp; Provisions</p>
                    <p className="text-[0.68rem] text-white/55">Anna Nagar Main · Chennai · GSTIN 33ABCDE1234F1Z7</p>
                  </div>
                  <span className="chip chip-dark">Demo</span>
                </div>
                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <p className="text-[0.62rem] font-bold uppercase tracking-[0.16em] text-[var(--color-lime)]">Tax invoice</p>
                    <p className="mono text-[0.72rem] text-white/70">INV/2026-27/000001</p>
                  </div>
                  <p className="text-[0.68rem] text-white/55">22 Dec 2026 · 11:42</p>
                </div>
              </div>
              <div className="px-5 py-4 text-[0.82rem]">
                <div className="flex justify-between gap-3 border-b border-dashed border-[#e4dfd3] pb-2 text-[0.68rem] uppercase tracking-[0.1em] text-ink-faint">
                  <span>Item</span>
                  <span>Amount</span>
                </div>
                {[
                  ["Sona Masoori Rice", "2 kg × ₹62.00", "124.00"],
                  ["Iodised Salt 1kg", "1 × ₹28.00", "28.00"],
                ].map(([name, meta, amount]) => (
                  <div key={name} className="flex items-start justify-between gap-3 border-b border-[#f1ede4] py-2.5">
                    <div>
                      <div className="font-medium text-ink">{name}</div>
                      <div className="text-[0.7rem] text-ink-faint">{meta} · GST 5%</div>
                    </div>
                    <div className="num font-medium">{amount}</div>
                  </div>
                ))}
                <div className="mt-3 space-y-1 text-[0.8rem]">
                  <div className="flex justify-between text-ink-soft">
                    <span>Taxable value</span>
                    <span className="num">₹152.00</span>
                  </div>
                  <div className="flex justify-between text-ink-soft">
                    <span>CGST 2.5% + SGST 2.5%</span>
                    <span className="num">₹7.60</span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between border-t border-[#e4dfd3] pt-2">
                    <span className="font-display text-lg">Total</span>
                    <span className="num font-display text-2xl font-semibold">₹159.60</span>
                  </div>
                  <div className="flex justify-between text-[0.76rem] text-ink-faint">
                    <span>Cash tendered</span>
                    <span className="num">₹200.00</span>
                  </div>
                  <div className="flex justify-between text-[0.76rem] text-ink-faint">
                    <span>Change returned</span>
                    <span className="num">₹40.40</span>
                  </div>
                </div>
                <div className="mt-4 flex items-center gap-2 rounded-lg bg-[var(--color-lime-soft)] px-3 py-2 text-[0.72rem] font-medium text-[#3d5410]">
                  <Icon name="check" className="h-4 w-4" /> Total confirmed by the server · cash ₹159.60 · GST ₹7.60
                </div>
              </div>
              <div className="rule-dotted h-2 opacity-40" />
            </div>
            <div className="absolute -bottom-6 -right-3 z-10 hidden rotate-[4deg] rounded-xl border border-[var(--color-line)] bg-white px-3 py-2 text-[0.7rem] leading-tight shadow-[0_18px_35px_-20px_rgba(20,33,27,0.5)] sm:block">
              <span className="font-semibold text-ink">Stock moved with the sale</span>
              <br />
              ledger balance = 76.000 kg
            </div>
          </div>
        </section>

        {/* capabilities */}
        <section id="capabilities" className="border-y border-[var(--color-line)] bg-white/60">
          <div className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-8 lg:py-20">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">What it does</p>
            <h2 className="mt-2 max-w-3xl font-display text-3xl leading-tight text-ink sm:text-[2.4rem]">
              Start at the counter. End with books that reconcile.
            </h2>
            <div className="mt-10 grid gap-5 md:grid-cols-2">
              {CAPABILITIES.map((c) => (
                <article key={c.title} className="card p-6">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--color-lime-soft)] text-[var(--color-forest)]">
                      <Icon name={c.icon} className="h-5 w-5" />
                    </span>
                    <h3 className="font-display text-xl text-ink">{c.title}</h3>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-ink-soft">{c.body}</p>
                  <ul className="mt-4 space-y-1.5 text-[0.8rem] text-ink-soft">
                    {c.points.map((point) => (
                      <li key={point} className="flex items-start gap-2">
                        <Icon name="check" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-forest-2)]" />
                        {point}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* templates */}
        <section id="templates" className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-8 lg:py-20">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">One engine, four starting points</p>
          <h2 className="mt-2 max-w-3xl font-display text-3xl leading-tight text-ink sm:text-[2.4rem]">
            Templates change the starting setup, never the maths.
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">
            Pick a template at onboarding. It sets the modules that are switched on and the default tax class.
            You can enable more modules later from settings; every invoice, stock movement and journal entry goes
            through the same engine.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]).map((code) => {
              const t = TEMPLATES[code];
              return (
                <article key={code} className="card flex flex-col p-5">
                  <h3 className="font-display text-xl leading-tight text-ink">{t.name}</h3>
                  <p className="mt-2 flex-1 text-[0.82rem] leading-relaxed text-ink-soft">{t.blurb}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {t.modules.map((m) => (
                      <span key={m} className="chip chip-grey">{MODULES[m].name}</span>
                    ))}
                  </div>
                  <p className="mt-3 text-[0.72rem] text-ink-faint">{t.examples}</p>
                </article>
              );
            })}
          </div>
          <p className="mt-4 text-[0.72rem] leading-relaxed text-ink-faint">
            * Pharmacy dispensing, prescription handling and other regulated activities need a separately verified
            compliance release. This build covers the billing engine only.
          </p>
        </section>

        {/* books */}
        <section id="books" className="border-y border-[var(--color-line)] bg-white/60">
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-16 sm:px-8 lg:grid-cols-2 lg:items-center lg:py-20">
            <div>
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">The books</p>
              <h2 className="mt-2 font-display text-3xl leading-tight text-ink sm:text-[2.4rem]">
                Accounting correctness by design, not by cleanup.
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-soft">
                A sale debits receivables and credits revenue and output tax. The cost of the goods sold leaves
                inventory at the same locked average cost. A payment moves cash against receivables. A supplier
                bill clears goods-received-not-invoiced and books input tax. All inside one database transaction.
              </p>
              <ul className="mt-5 space-y-2 text-sm text-ink-soft">
                {[
                  "A database trigger rejects any journal that does not balance at commit.",
                  "Issued invoices, credit notes, payments, stock movements and audit entries are append-only.",
                  "Closed periods refuse new postings on every write path, including back-dated imports.",
                  "Management reports say what they are and drill back to the source journal.",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-forest-2)]" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="card overflow-hidden p-0">
              <div className="flex items-center justify-between border-b border-[var(--color-line)] bg-[#fbf8f1] px-5 py-3">
                <span className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-ink-faint">Journal · counter sale</span>
                <span className="chip chip-green">Balanced</span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th className="text-right">Debit</th>
                      <th className="text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ["1000 Cash in hand", "159.60", ""],
                      ["4000 Sales revenue", "", "152.00"],
                      ["2030 Output GST payable", "", "7.60"],
                      ["5000 Cost of goods sold", "108.00", ""],
                      ["1100 Inventory", "", "108.00"],
                    ].map(([account, dr, cr]) => (
                      <tr key={account}>
                        <td>{account}</td>
                        <td className="num text-right">{dr || "—"}</td>
                        <td className="num text-right">{cr || "—"}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold">
                      <td>Total</td>
                      <td className="num text-right">₹267.60</td>
                      <td className="num text-right">₹267.60</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="border-t border-[var(--color-line)] px-5 py-3 text-[0.72rem] leading-relaxed text-ink-faint">
                Illustrative journal from the receipt above, at an average cost of ₹54.00 per kg. A separate receipt
                journal moves cash against receivables, so AR nets to zero on a fully paid bill.
              </p>
            </div>
          </div>
        </section>

        {/* pricing */}
        <section id="pricing" className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-8 lg:py-20">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">Pricing</p>
          <h2 className="mt-2 font-display text-3xl leading-tight text-ink sm:text-[2.4rem]">Start free. Pay when you grow into more counters.</h2>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {(Object.keys(PLANS) as (keyof typeof PLANS)[]).map((code) => {
              const p = PLANS[code];
              const featured = code === "starter";
              return (
                <article key={code} className={`card p-7 ${featured ? "ring-2 ring-[var(--color-forest)]" : ""}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-2xl text-ink">{p.name}</h3>
                      <p className="mt-1 text-sm text-ink-soft">{p.blurb}</p>
                    </div>
                    {featured ? <span className="chip chip-lime">Recommended</span> : null}
                  </div>
                  <p className="mt-5 flex items-baseline gap-1.5">
                    <span className="num font-display text-4xl font-semibold text-ink">{p.currency === "INR" ? "₹" : p.currency}{p.priceMonthly ?? 0}</span>
                    <span className="text-xs text-ink-faint">{p.priceNote}</span>
                  </p>
                  <ul className="mt-5 space-y-2 text-sm text-ink-soft">
                    <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 text-[var(--color-forest-2)]" /> {p.limits.branches} branches</li>
                    <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 text-[var(--color-forest-2)]" /> {p.limits.registersPerBranch} registers per branch</li>
                    <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 text-[var(--color-forest-2)]" /> {p.limits.staff} staff logins</li>
                    <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 text-[var(--color-forest-2)]" /> All {MODULE_CODES.length} billing modules available</li>
                  </ul>
                  <Link href="/register" className={`btn mt-6 w-full ${featured ? "btn-primary" : "btn-outline"}`}>
                    {code === "starter" ? "Start the pilot" : "Create a workspace"}
                  </Link>
                </article>
              );
            })}
          </div>
          <p className="mt-4 max-w-3xl text-[0.74rem] leading-relaxed text-ink-faint">
            Prices are shown for planning. Online subscription payments, GST filing, e-invoicing clearance and
            e-way bills are not switched on in this release. Nothing here is a tax or legal opinion; have your
            accountant review tax settings, rates and reports before using them for compliance.
          </p>
        </section>

        <section className="mx-auto w-full max-w-6xl px-5 pb-20 sm:px-8">
          <div className="overflow-hidden rounded-[1.4rem] bg-[var(--color-forest)] px-7 py-10 text-white sm:px-12">
            <div className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-white/45">Ready when you are</p>
                <h2 className="mt-2 max-w-xl font-display text-3xl leading-tight sm:text-4xl">Start with today&apos;s first bill. Close the books at the end of the month.</h2>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <Link href="/register" className="btn btn-lime">Create your business</Link>
                <Link href="/login" className="btn btn-dark-outline">Demo accounts</Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--color-line)] bg-white/50">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 py-8 text-[0.78rem] text-ink-faint sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>© {new Date().getFullYear()} Universal Billing · an original standalone billing engine. Fictional demo data only.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/help" className="hover:text-ink">Help &amp; limits</Link>
            <Link href="/login" className="hover:text-ink">Sign in</Link>
            <Link href="/register" className="hover:text-ink">Create account</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
