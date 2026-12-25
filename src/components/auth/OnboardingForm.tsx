"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage, newOperationId } from "@/lib/client";
import { MODULES, TEMPLATES } from "@/lib/features";
import { STATES } from "@/lib/india";

type TemplateCode = keyof typeof TEMPLATES;

const CURRENCIES = ["INR", "USD", "GBP", "EUR", "AED", "SGD", "LKR"];

export default function OnboardingForm({ defaultEmail, defaultName }: { defaultEmail: string; defaultName: string }) {
  const router = useRouter();
  const [opKey] = useState(() => newOperationId());
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<TemplateCode>("retail");
  const [stateCode, setStateCode] = useState("33");
  const [gstin, setGstin] = useState("");
  const [pricesIncludeTax, setPricesIncludeTax] = useState(false);
  const [currency, setCurrency] = useState("INR");
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [pincode, setPincode] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(defaultEmail);
  const [branchName, setBranchName] = useState("Main branch");
  const [registerName, setRegisterName] = useState("Counter 1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = TEMPLATES[template];

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await apiRequest<{ slug: string; next: string }>("/api/v1/tenants", {
        method: "POST",
        idempotencyKey: opKey,
        body: {
          name,
          template,
          stateCode,
          gstin: gstin.trim() || null,
          pricesIncludeTax,
          currency,
          timezone: "Asia/Kolkata",
          addressLine: addressLine || null,
          city: city || null,
          pincode: pincode || null,
          phone: phone || null,
          email: email || null,
          branchName: branchName || null,
          registerName: registerName || null,
        },
      });
      router.push(`/app/${data.slug}/dashboard`);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-6 lg:grid-cols-[1.25fr_0.75fr]" noValidate>
      <div className="space-y-7">
        <section>
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-ink-faint">1 · The business</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="ob-name">Business name</label>
              <input id="ob-name" className="field" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Nila Stores" />
              <p className="hint mt-1.5">This appears on invoices and receipts. The workspace URL is generated from it.</p>
            </div>
            <div>
              <label className="label" htmlFor="ob-phone">Phone</label>
              <input id="ob-phone" className="field" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 44 4000 0000" />
            </div>
            <div>
              <label className="label" htmlFor="ob-email">Billing email</label>
              <input id="ob-email" className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="hello@yourbusiness.in" />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="ob-address">Address line</label>
              <input id="ob-address" className="field" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} placeholder="Street, area" />
            </div>
            <div>
              <label className="label" htmlFor="ob-city">City</label>
              <input id="ob-city" className="field" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Chennai" />
            </div>
            <div>
              <label className="label" htmlFor="ob-pincode">PIN code</label>
              <input id="ob-pincode" className="field" value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="600040" />
            </div>
          </div>
        </section>

        <section>
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-ink-faint">2 · Start setup</h2>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {(Object.keys(TEMPLATES) as TemplateCode[]).map((code) => {
              const t = TEMPLATES[code];
              const active = template === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setTemplate(code)}
                  aria-pressed={active}
                  className={`rounded-2xl border p-4 text-left transition ${active ? "border-[var(--color-forest)] bg-[var(--color-lime-soft)]" : "border-[var(--color-line)] bg-white hover:border-[#c9c0af]"}`}
                >
                  <span className="block text-sm font-semibold text-ink">{t.name}</span>
                  <span className="mt-1 block text-[0.76rem] leading-snug text-ink-soft">{t.blurb}</span>
                  <span className="mt-2 flex flex-wrap gap-1">
                    {t.modules.map((m) => (
                      <span key={m} className="chip chip-grey">{MODULES[m].name}</span>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="hint mt-2">Default tax class: {template === "retail" || template === "food_service" ? "GST 5%" : "GST 18%"}. You can add or edit items and switch modules later.</p>
        </section>

        <section>
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-ink-faint">3 · Tax &amp; pricing</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ob-state">State of place of business</label>
              <select id="ob-state" className="field" value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
                {STATES.map((s) => (
                  <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="ob-gstin">GSTIN (optional)</label>
              <input id="ob-gstin" className="field mono uppercase" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="Leave blank if unregistered" maxLength={15} />
              <p className="hint mt-1.5">Format and check digit are validated offline. Leave blank to issue bills of supply without GST.</p>
            </div>
            <div>
              <label className="label" htmlFor="ob-currency">Currency</label>
              <select id="ob-currency" className="field" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <p className="hint mt-1.5">Stored on every invoice. GST rates stay as per your tax classes.</p>
            </div>
            <label className="flex items-start gap-2.5 rounded-2xl border border-[var(--color-line)] bg-white p-3.5 text-sm text-ink-soft">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-forest)]" checked={pricesIncludeTax} onChange={(e) => setPricesIncludeTax(e.target.checked)} />
              <span>
                My selling prices include GST
                <span className="mt-1 block text-[0.74rem] leading-snug text-ink-faint">MRP-style inclusive pricing. Tax is extracted from the price instead of added on top. Can be changed later.</span>
              </span>
            </label>
          </div>
          <div className="alert alert-info mt-4">
            <strong>India GST pack.</strong> Tax invoices and bills of supply are produced from seller registration,
            branch state and customer state. E-invoicing/IRN and e-way bill submission are <em>not</em> wired in this
            release; B2B invoices are marked for manual review instead of pretending clearance happened.
          </div>
        </section>

        <section>
          <h2 className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-ink-faint">4 · First branch &amp; counter</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ob-branch">Branch name</label>
              <input id="ob-branch" className="field" value={branchName} onChange={(e) => setBranchName(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="ob-register">Register name</label>
              <input id="ob-register" className="field" value={registerName} onChange={(e) => setRegisterName(e.target.value)} />
            </div>
          </div>
          <p className="hint mt-2">The first register is where your counter shift opens. You can add another branch or register later within your plan limits.</p>
        </section>

        {error ? (
          <div className="alert alert-error" role="alert">{error}</div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary px-5" disabled={busy}>
            {busy ? "Setting up your business…" : "Create business & open workspace"}
          </button>
          <span className="hint">One request, one transaction: if anything fails, nothing half-exists.</span>
        </div>
      </div>

      <aside className="space-y-4">
        <div className="card p-5">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-ink-faint">What gets created</p>
          <ul className="mt-3 space-y-2.5 text-[0.82rem] leading-relaxed text-ink-soft">
            {[
              ["One tenant", "with you as owner and full permissions"],
              ["Eight tested roles", "owner, manager, cashier, inventory, purchasing, accountant, sales, auditor"],
              ["Modules", selected.modules.map((m) => MODULES[m].name).join(", ")],
              ["Chart of accounts", "cash, bank/UPI clearing, AR, AP, inventory, GST, revenue, COGS and equity"],
              ["Monthly fiscal periods", "April–March for the current year, open for posting"],
              ["Number series", "INV, BOS, CN, GRN and supplier bills, six-digit, per fiscal year"],
              ["Tax classes", "GST 5/12/18/28/0%, exempt, nil-rated and non-GST supply"],
              ["One branch and register", "with your state for place of supply"],
            ].map(([title, body]) => (
              <li key={title}>
                <span className="font-semibold text-ink">{title}</span> — {body}
              </li>
            ))}
          </ul>
        </div>
        <div className="card p-5">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-ink-faint">Before you go live</p>
          <ol className="mt-3 space-y-2 text-[0.82rem] leading-relaxed text-ink-soft">
            <li>1. Add items (or import from a supplier list later) and, if you sell services, mark them service items.</li>
            <li>2. Open a shift on the counter register.</li>
            <li>3. Ring up a test sale and check the receipt and the trial balance.</li>
            <li>4. Have your accountant review tax classes, inclusive/exclusive pricing and opening stock.</li>
          </ol>
          <p className="hint mt-3">Signed in as {defaultName}. You can create more businesses later from the business switcher.</p>
        </div>
      </aside>
    </form>
  );
}
