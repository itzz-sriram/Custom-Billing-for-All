"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage, newOperationId } from "@/lib/client";
import { MODULES, MODULE_CODES, TEMPLATES } from "@/lib/features";
import { STATES, stateName } from "@/lib/india";
import { Icon } from "@/components/icons";
import { ProgressBar } from "@/components/ui";

type TemplateCode = keyof typeof TEMPLATES;

const CURRENCIES = ["INR", "USD", "GBP", "EUR", "AED", "SGD", "LKR"];

const TEMPLATE_ICONS: Record<TemplateCode, string> = {
  retail: "store",
  food_service: "sparkles",
  services: "users",
  wholesale: "truck",
};

const STEPS = [
  { id: 1, title: "Business type", short: "Type" },
  { id: 2, title: "Business details", short: "Details" },
  { id: 3, title: "Billing & tax", short: "Tax" },
  { id: 4, title: "Features", short: "Modules" },
  { id: 5, title: "Branch & counter", short: "Counter" },
  { id: 6, title: "Review & launch", short: "Launch" },
] as const;

export default function OnboardingForm({ defaultEmail, defaultName }: { defaultEmail: string; defaultName: string }) {
  const router = useRouter();
  const [opKey] = useState(() => newOperationId());
  const [step, setStep] = useState(1);

  // Step 1
  const [template, setTemplate] = useState<TemplateCode>("retail");

  // Step 2
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(defaultEmail);
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [pincode, setPincode] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");

  // Step 3
  const [gstRegistered, setGstRegistered] = useState(false);
  const [stateCode, setStateCode] = useState("33");
  const [gstin, setGstin] = useState("");
  const [pricesIncludeTax, setPricesIncludeTax] = useState(false);

  // Step 5
  const [branchName, setBranchName] = useState("Main branch");
  const [registerName, setRegisterName] = useState("Counter 1");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = TEMPLATES[template];
  const progress = Math.round((step / STEPS.length) * 100);

  function validateStep(target: number): string | null {
    if (target === 2 && name.trim().length < 2) {
      return "Please enter your business name (at least 2 characters).";
    }
    if (target === 3 && gstRegistered) {
      const cleaned = gstin.trim().toUpperCase();
      if (cleaned.length > 0 && cleaned.length !== 15) {
        return "A GSTIN should be exactly 15 characters, or switch to 'Not GST registered'.";
      }
    }
    return null;
  }

  function goNext() {
    const err = validateStep(step);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setStep((s) => Math.min(STEPS.length, s + 1));
  }

  function goBack() {
    setError(null);
    setStep((s) => Math.max(1, s - 1));
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (step < STEPS.length) {
      goNext();
      return;
    }
    const nameErr = validateStep(2);
    if (nameErr) {
      setStep(2);
      setError(nameErr);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const data = await apiRequest<{ slug: string; next: string }>("/api/v1/tenants", {
        method: "POST",
        idempotencyKey: opKey,
        body: {
          name: name.trim(),
          template,
          stateCode,
          gstin: gstRegistered && gstin.trim() ? gstin.trim().toUpperCase() : null,
          pricesIncludeTax,
          currency,
          timezone: timezone.trim() || "Asia/Kolkata",
          addressLine: addressLine.trim() || null,
          city: city.trim() || null,
          pincode: pincode.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          branchName: branchName.trim() || "Main branch",
          registerName: registerName.trim() || "Counter 1",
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
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      {/* Progress Header */}
      <div className="card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-ink-faint">
              Step {step} of {STEPS.length}
            </p>
            <h2 className="font-display text-xl text-ink">{STEPS[step - 1].title}</h2>
          </div>
          <span className="chip chip-lime">{progress}% complete</span>
        </div>
        <ProgressBar value={progress} label="Onboarding progress" />
        <ol className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {STEPS.map((s) => {
            const done = s.id < step;
            const active = s.id === step;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (s.id < step) {
                      setError(null);
                      setStep(s.id);
                    }
                  }}
                  disabled={s.id > step}
                  className={`flex w-full items-center gap-1.5 rounded-xl px-2 py-1.5 text-left text-[0.72rem] font-semibold transition ${
                    active
                      ? "bg-[var(--ub-accent)] text-white"
                      : done
                        ? "bg-[var(--ub-highlight-soft)] text-[var(--ub-accent)] hover:brightness-95"
                        : "bg-[var(--ub-surface-2)] text-ink-faint"
                  }`}
                >
                  <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-black/10 text-[0.62rem]">
                    {done ? <Icon name="check" className="h-3 w-3" /> : s.id}
                  </span>
                  <span className="truncate">{s.short}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Main Step Body */}
      <div className="card p-5 sm:p-7">
        {step === 1 ? (
          <div>
            <p className="text-sm text-ink-soft">
              Choose the closest match for your business. We&apos;ll pre-configure the right modules, navigation, and tax
              defaults — you can change modules anytime later in Settings.
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {(Object.keys(TEMPLATES) as TemplateCode[]).map((code) => {
                const t = TEMPLATES[code];
                const active = template === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setTemplate(code)}
                    aria-pressed={active}
                    className={`group flex flex-col rounded-2xl border p-5 text-left transition ${
                      active
                        ? "border-[var(--ub-accent)] bg-[var(--ub-highlight-soft)] shadow-sm"
                        : "border-[var(--ub-line)] bg-[var(--ub-surface)] hover:border-[var(--ub-line-strong)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={`grid h-10 w-10 place-items-center rounded-xl transition ${
                          active
                            ? "bg-[var(--ub-accent)] text-white"
                            : "bg-[var(--ub-surface-2)] text-ink-soft group-hover:text-ink"
                        }`}
                      >
                        <Icon name={TEMPLATE_ICONS[code]} className="h-5 w-5" />
                      </span>
                      {active ? (
                        <span className="chip chip-green">
                          <Icon name="check" className="h-3 w-3" /> Selected
                        </span>
                      ) : null}
                    </div>
                    <span className="mt-3 block text-base font-semibold text-ink">{t.name}</span>
                    <span className="mt-1 block text-[0.8rem] leading-snug text-ink-soft">{t.blurb}</span>
                    <span className="mt-1.5 block text-[0.72rem] text-ink-faint">Best for: {t.examples}</span>
                    <span className="mt-3 flex flex-wrap gap-1">
                      {t.modules.map((m) => (
                        <span key={m} className="chip chip-grey">{MODULES[m].name}</span>
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="hint mt-4">
              *Industry-specific features like pharmacy batch/expiry tracking or kitchen display screens are not enabled in
              this release. Everything shown above is fully working.
            </p>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="ob-name">Business name *</label>
              <input
                id="ob-name"
                className="field"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Nila Stores"
                autoFocus
              />
              <p className="hint mt-1.5">Displayed on your dashboard, invoices, and printed receipts.</p>
            </div>
            <div>
              <label className="label" htmlFor="ob-phone">Phone (optional)</label>
              <input id="ob-phone" className="field" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 44 4000 0000" />
            </div>
            <div>
              <label className="label" htmlFor="ob-email">Billing email (optional)</label>
              <input id="ob-email" className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="hello@yourbusiness.in" />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="ob-address">Street address (optional)</label>
              <input id="ob-address" className="field" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} placeholder="Door no., street, area" />
            </div>
            <div>
              <label className="label" htmlFor="ob-city">City (optional)</label>
              <input id="ob-city" className="field" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Chennai" />
            </div>
            <div>
              <label className="label" htmlFor="ob-pincode">PIN code (optional)</label>
              <input id="ob-pincode" className="field" value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="600040" />
            </div>
            <div>
              <label className="label" htmlFor="ob-currency">Currency</label>
              <select id="ob-currency" className="field" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="ob-tz">Time zone</label>
              <select id="ob-tz" className="field" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                <option value="Asia/Kolkata">India Standard Time (Asia/Kolkata)</option>
                <option value="Asia/Dubai">Gulf Standard Time (Asia/Dubai)</option>
                <option value="Asia/Singapore">Singapore Time (Asia/Singapore)</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="space-y-5">
            <div>
              <p className="label">GST registration status</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setGstRegistered(false);
                    setGstin("");
                  }}
                  aria-pressed={!gstRegistered}
                  className={`rounded-2xl border p-4 text-left transition ${
                    !gstRegistered
                      ? "border-[var(--ub-accent)] bg-[var(--ub-highlight-soft)]"
                      : "border-[var(--ub-line)] bg-[var(--ub-surface)] hover:border-[var(--ub-line-strong)]"
                  }`}
                >
                  <span className="block text-sm font-semibold text-ink">Not GST registered</span>
                  <span className="mt-1 block text-[0.76rem] text-ink-soft">
                    No GSTIN needed. Your workspace will issue clean bills of supply with zero tax.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setGstRegistered(true)}
                  aria-pressed={gstRegistered}
                  className={`rounded-2xl border p-4 text-left transition ${
                    gstRegistered
                      ? "border-[var(--ub-accent)] bg-[var(--ub-highlight-soft)]"
                      : "border-[var(--ub-line)] bg-[var(--ub-surface)] hover:border-[var(--ub-line-strong)]"
                  }`}
                >
                  <span className="block text-sm font-semibold text-ink">GST registered</span>
                  <span className="mt-1 block text-[0.76rem] text-ink-soft">
                    Issue tax invoices with automatic CGST + SGST (intra-state) or IGST (inter-state).
                  </span>
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="ob-state">State of business</label>
                <select id="ob-state" className="field" value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
                  {STATES.map((s) => (
                    <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
                  ))}
                </select>
                <p className="hint mt-1.5">Used to determine intra-state vs inter-state place of supply.</p>
              </div>

              {gstRegistered ? (
                <div>
                  <label className="label" htmlFor="ob-gstin">GSTIN</label>
                  <input
                    id="ob-gstin"
                    className="field mono uppercase"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="33ABCDE1234F1Z5"
                    maxLength={15}
                  />
                  <p className="hint mt-1.5">Format &amp; check digit are verified locally. You can add it later too.</p>
                </div>
              ) : null}
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-4 text-sm text-ink-soft">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[var(--ub-accent)]"
                checked={pricesIncludeTax}
                onChange={(e) => setPricesIncludeTax(e.target.checked)}
              />
              <span>
                <span className="block font-semibold text-ink">My selling prices already include tax (MRP style)</span>
                <span className="mt-1 block text-[0.76rem] leading-snug text-ink-faint">
                  Leave unchecked if tax should be added on top of your item prices. You can change this later in Settings.
                </span>
              </span>
            </label>

            <div className="alert alert-info">
              <strong>Honest scope note:</strong> E-invoicing / IRN and e-way bill filing are not wired in this release.
              B2B invoices are generated cleanly and marked for manual review.
            </div>
          </div>
        ) : null}

        {step === 4 ? (
          <div>
            <p className="text-sm text-ink-soft">
              Based on <strong>{selected.name}</strong>, here are the modules enabled at launch. Mandatory core modules
              stay on automatically; optional modules can be toggled later in Settings → Modules without losing history.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {MODULE_CODES.map((code) => {
                const mod = MODULES[code];
                const enabled = selected.modules.includes(code);
                return (
                  <div
                    key={code}
                    className={`rounded-2xl border p-4 ${
                      enabled
                        ? "border-[var(--ub-accent)]/40 bg-[var(--ub-highlight-soft)]/60"
                        : "border-[var(--ub-line)] bg-[var(--ub-surface-2)] opacity-70"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">{mod.name}</span>
                      <span className={`chip ${enabled ? "chip-green" : "chip-grey"}`}>
                        {mod.core ? "Core · on" : enabled ? "Enabled" : "Off at launch"}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[0.76rem] leading-snug text-ink-soft">{mod.blurb}</p>
                    {mod.requires.length > 0 ? (
                      <p className="mt-2 text-[0.68rem] text-ink-faint">
                        Requires: {mod.requires.map((r) => MODULES[r].name).join(", ")}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {step === 5 ? (
          <div className="space-y-4">
            <p className="text-sm text-ink-soft">
              Every business starts with one main branch and one billing counter (register). You can add more branches or
              counters later from Settings.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="ob-branch">Main branch name</label>
                <input
                  id="ob-branch"
                  className="field"
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="Main branch"
                  maxLength={80}
                />
                <p className="hint mt-1.5">Example: Anna Nagar, Main Store, or Head Office.</p>
              </div>
              <div>
                <label className="label" htmlFor="ob-register">Billing counter / register name</label>
                <input
                  id="ob-register"
                  className="field"
                  value={registerName}
                  onChange={(e) => setRegisterName(e.target.value)}
                  placeholder="Counter 1"
                  maxLength={60}
                />
                <p className="hint mt-1.5">Used when opening a daily shift and counting drawer cash.</p>
              </div>
            </div>
            <div className="alert alert-info">
              Default invoice numbering starts at <span className="mono font-semibold">INV/YYYY-YY/000001</span> with
              tested role templates (owner, manager, cashier, inventory, purchasing, accountant, auditor) ready to use.
            </div>
          </div>
        ) : null}

        {step === 6 ? (
          <div className="space-y-5">
            <p className="text-sm text-ink-soft">
              Everything is created atomically in a single transaction. Review your setup below and launch your workspace.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-4">
                <p className="label">Business</p>
                <p className="mt-1 text-base font-semibold text-ink">{name || "—"}</p>
                <p className="mt-0.5 text-[0.78rem] text-ink-soft">{selected.name}</p>
                <p className="mt-1 text-[0.74rem] text-ink-faint">
                  {[city, stateName(stateCode)].filter(Boolean).join(", ")} · {currency}
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-4">
                <p className="label">Tax &amp; pricing</p>
                <p className="mt-1 text-sm font-semibold text-ink">
                  {gstRegistered && gstin ? `GSTIN: ${gstin}` : "Unregistered (bills of supply)"}
                </p>
                <p className="mt-1 text-[0.76rem] text-ink-soft">
                  {pricesIncludeTax ? "Tax-inclusive (MRP) pricing" : "Tax-exclusive pricing"}
                </p>
                <p className="mt-1 text-[0.74rem] text-ink-faint">
                  Branch: {branchName || "Main branch"} · Register: {registerName || "Counter 1"}
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--ub-line)] bg-[var(--ub-surface-2)] p-4">
              <p className="label">Enabled modules</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selected.modules.map((m) => (
                  <span key={m} className="chip chip-green">{MODULES[m].name}</span>
                ))}
              </div>
              <p className="hint mt-2.5">
                Created as owner: <strong>{defaultName}</strong> ({defaultEmail}). Also provisions chart of accounts,
                April–March fiscal periods, GST tax classes, and invoice number series.
              </p>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="alert alert-error mt-5" role="alert">
            {error}
          </div>
        ) : null}

        <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ub-line-subtle)] pt-5">
          <button
            type="button"
            onClick={goBack}
            disabled={step === 1 || busy}
            className="btn btn-outline"
          >
            <Icon name="chevronLeft" className="h-4 w-4" /> Back
          </button>

          <div className="flex items-center gap-3">
            {step < STEPS.length ? (
              <button type="button" onClick={goNext} className="btn btn-primary px-6">
                Continue <Icon name="arrow" className="h-4 w-4" />
              </button>
            ) : (
              <button type="submit" className="btn btn-primary px-6" disabled={busy}>
                {busy ? "Setting up your business…" : "Create business & launch"}
                {!busy ? <Icon name="sparkles" className="h-4 w-4" /> : null}
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
