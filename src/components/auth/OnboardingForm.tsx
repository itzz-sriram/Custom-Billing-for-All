"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, errorMessage, newOperationId } from "@/lib/client";
import { MODULES, MODULE_CODES, TEMPLATES, type ModuleCode } from "@/lib/features";
import { STATES } from "@/lib/india";
import { Icon } from "@/components/icons";

type TemplateCode = keyof typeof TEMPLATES;

const CURRENCIES = ["INR", "USD", "GBP", "EUR", "AED", "SGD", "LKR"];
const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York"];

const STEPS = [
  { id: 1, label: "Business type" },
  { id: 2, label: "Details" },
  { id: 3, label: "Billing & tax" },
  { id: 4, label: "Features" },
  { id: 5, label: "Branch & counter" },
  { id: 6, label: "Review & launch" },
] as const;

const TEMPLATE_ICONS: Record<string, string> = {
  retail: "store",
  food_service: "utensils",
  services: "briefcase",
  wholesale: "truck",
};

export default function OnboardingForm({ defaultEmail, defaultName }: { defaultEmail: string; defaultName: string }) {
  const router = useRouter();
  const [opKey] = useState(() => newOperationId());
  const [step, setStep] = useState(1);

  const [name, setName] = useState("");
  const [template, setTemplate] = useState<TemplateCode>("retail");
  const [selectedPreset, setSelectedPreset] = useState<string>("retail");
  const [stateCode, setStateCode] = useState("33");
  const [isGstRegistered, setIsGstRegistered] = useState(false);
  const [gstin, setGstin] = useState("");
  const [pricesIncludeTax, setPricesIncludeTax] = useState(false);
  const [currency, setCurrency] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [pincode, setPincode] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(defaultEmail);
  const [branchName, setBranchName] = useState("Main branch");
  const [registerName, setRegisterName] = useState("Counter 1");
  const [enabledModules, setEnabledModules] = useState<ModuleCode[]>(TEMPLATES.retail.modules);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedTemplate = TEMPLATES[template];

  function selectPreset(presetKey: string, tpl: TemplateCode) {
    setSelectedPreset(presetKey);
    setTemplate(tpl);
    setEnabledModules([...TEMPLATES[tpl].modules]);
  }

  function toggleModule(code: ModuleCode) {
    const def = MODULES[code];
    if (def.core) return;
    setEnabledModules((prev) => {
      if (prev.includes(code)) {
        // Prevent removing if a dependent is enabled
        const dependents = MODULE_CODES.filter((m) => prev.includes(m) && MODULES[m].requires.includes(code));
        if (dependents.length > 0) return prev;
        return prev.filter((m) => m !== code);
      } else {
        // Auto-add required dependencies
        const next = new Set([...prev, code, ...def.requires]);
        return MODULE_CODES.filter((m) => next.has(m));
      }
    });
  }

  function nextStep() {
    setError(null);
    if (step === 2 && name.trim().length < 2) {
      setError("Please enter your business name (at least 2 characters) before continuing.");
      return;
    }
    if (step === 3 && isGstRegistered && gstin.trim().length !== 15) {
      setError("Enter a valid 15-character GSTIN, or switch off GST registration to issue bills of supply.");
      return;
    }
    setStep((s) => Math.min(6, s + 1));
  }

  function prevStep() {
    setError(null);
    setStep((s) => Math.max(1, s - 1));
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (step < 6) {
      nextStep();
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
          gstin: isGstRegistered ? gstin.trim().toUpperCase() || null : null,
          pricesIncludeTax,
          currency,
          timezone,
          addressLine: addressLine.trim() || null,
          city: city.trim() || null,
          pincode: pincode.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          branchName: branchName.trim() || "Main branch",
          registerName: registerName.trim() || "Counter 1",
        },
      });
      // Apply any custom module toggles if the owner changed them from the template defaults
      const defaults = new Set(selectedTemplate.modules);
      for (const code of MODULE_CODES) {
        if (MODULES[code].core) continue;
        const shouldBeOn = enabledModules.includes(code);
        if (shouldBeOn !== defaults.has(code)) {
          try {
            await apiRequest("/api/v1/settings/modules", {
              method: "PATCH",
              tenantSlug: data.slug,
              body: { module: code, enabled: shouldBeOn },
            });
          } catch {
            // Keep onboarding smooth; modules can also be toggled in Settings
          }
        }
      }
      router.push(`/app/${data.slug}/dashboard?welcome=1`);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  const stateLabel = STATES.find((s) => s.code === stateCode)?.name ?? stateCode;

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      {/* Stepper */}
      <nav aria-label="Onboarding progress" className="overflow-x-auto pb-1">
        <ol className="flex min-w-[540px] items-center gap-1.5">
          {STEPS.map((s) => {
            const done = step > s.id;
            const active = step === s.id;
            return (
              <li key={s.id} className="flex flex-1 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => (s.id <= step ? setStep(s.id) : undefined)}
                  className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${
                    active
                      ? "bg-[var(--primary)] text-white"
                      : done
                        ? "bg-[var(--accent-soft)] text-ink hover:brightness-95"
                        : "bg-[var(--surface-2)] text-ink-faint"
                  }`}
                >
                  <span
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[0.65rem] font-bold ${
                      active
                        ? "bg-white/20 text-white"
                        : done
                          ? "bg-[var(--primary)] text-white"
                          : "bg-[var(--border)] text-ink-faint"
                    }`}
                  >
                    {done ? <Icon name="check" className="h-3 w-3" /> : s.id}
                  </span>
                  <span className="truncate">{s.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Step 1: Select business type */}
      {step === 1 ? (
        <section className="fade-up space-y-4">
          <div>
            <h2 className="font-display text-2xl text-ink">What kind of business are you setting up?</h2>
            <p className="mt-1 text-sm text-ink-soft">
              Choose the closest starting template. You can turn individual modules on or off at any time without losing data.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(TEMPLATES) as TemplateCode[]).map((code) => {
              const t = TEMPLATES[code];
              const active = selectedPreset === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => selectPreset(code, code)}
                  aria-pressed={active}
                  className={`flex flex-col rounded-2xl border p-4 text-left transition ${
                    active
                      ? "border-[var(--primary)] bg-[var(--accent-soft)] ring-1 ring-[var(--primary)]"
                      : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--surface)] text-[var(--primary)] border border-[var(--border)]">
                      <Icon name={TEMPLATE_ICONS[code] ?? "store"} className="h-4.5 w-4.5" />
                    </span>
                    {active ? <span className="chip chip-green">Selected</span> : null}
                  </div>
                  <span className="mt-3 text-base font-semibold text-ink">{t.name}</span>
                  <span className="mt-1 text-[0.8rem] leading-snug text-ink-soft">{t.blurb}</span>
                  <span className="mt-3 flex flex-wrap gap-1">
                    {t.modules.map((m) => (
                      <span key={m} className="chip chip-grey">{MODULES[m].name}</span>
                    ))}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => selectPreset("custom", "retail")}
              aria-pressed={selectedPreset === "custom"}
              className={`flex flex-col rounded-2xl border p-4 text-left transition sm:col-span-2 ${
                selectedPreset === "custom"
                  ? "border-[var(--primary)] bg-[var(--accent-soft)] ring-1 ring-[var(--primary)]"
                  : "border-dashed border-[var(--border-strong)] bg-[var(--surface-2)] hover:border-[var(--primary)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-semibold text-ink">
                  <Icon name="sliders" className="h-4.5 w-4.5 text-[var(--primary)]" />
                  Custom configuration
                </span>
                {selectedPreset === "custom" ? <span className="chip chip-green">Selected</span> : null}
              </div>
              <span className="mt-1 text-[0.8rem] text-ink-soft">
                Start with core invoicing and pick exactly which supported modules you want in Step 4.
              </span>
            </button>
          </div>
        </section>
      ) : null}

      {/* Step 2: Business details */}
      {step === 2 ? (
        <section className="fade-up space-y-4">
          <div>
            <h2 className="font-display text-2xl text-ink">Tell us about your business</h2>
            <p className="mt-1 text-sm text-ink-soft">Only the business name is required right now. You can fill in the rest later in Settings.</p>
          </div>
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
              <p className="hint mt-1">Printed on invoices and receipts. Your workspace link is generated automatically.</p>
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
              <label className="label" htmlFor="ob-address">Address (optional)</label>
              <input id="ob-address" className="field" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} placeholder="Street, area" />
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
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </select>
            </div>
          </div>
        </section>
      ) : null}

      {/* Step 3: Billing & tax */}
      {step === 3 ? (
        <section className="fade-up space-y-4">
          <div>
            <h2 className="font-display text-2xl text-ink">Billing &amp; GST preferences</h2>
            <p className="mt-1 text-sm text-ink-soft">Configure how invoices calculate tax. If you are not GST registered, we issue bills of supply without GST.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ob-state">State of place of business</label>
              <select id="ob-state" className="field" value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
                {STATES.map((s) => (
                  <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
                ))}
              </select>
            </div>
            <label className="flex items-start gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm text-ink">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
                checked={isGstRegistered}
                onChange={(e) => setIsGstRegistered(e.target.checked)}
              />
              <span>
                <span className="font-semibold">Registered for GST</span>
                <span className="mt-0.5 block text-xs text-ink-faint">Turn on to enter your 15-character GSTIN and issue GST tax invoices.</span>
              </span>
            </label>
            {isGstRegistered ? (
              <div className="sm:col-span-2">
                <label className="label" htmlFor="ob-gstin">GSTIN</label>
                <input
                  id="ob-gstin"
                  className="field mono uppercase"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="33ABCDE1234F1Z7"
                  maxLength={15}
                />
                <p className="hint mt-1">Format, state code, and check digit are verified on creation.</p>
              </div>
            ) : null}
            <label className="flex items-start gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm text-ink sm:col-span-2">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
                checked={pricesIncludeTax}
                onChange={(e) => setPricesIncludeTax(e.target.checked)}
              />
              <span>
                <span className="font-semibold">My selling prices include GST (MRP / tax-inclusive)</span>
                <span className="mt-0.5 block text-xs text-ink-faint">
                  When checked, tax is extracted from the selling price instead of added on top. Leave unchecked for tax-exclusive pricing.
                </span>
              </span>
            </label>
          </div>
          <div className="alert alert-info">
            <strong>Defaults set for you:</strong> Six-digit fiscal-year numbering (<span className="mono">INV/2026-27/000001</span>),
            exact paisa totals, and manual confirmation for Cash, UPI, Card, and Bank payments. E-invoicing (IRN) and
            payment gateways are not connected in this release.
          </div>
        </section>
      ) : null}

      {/* Step 4: Enable features */}
      {step === 4 ? (
        <section className="fade-up space-y-4">
          <div>
            <h2 className="font-display text-2xl text-ink">Choose your features</h2>
            <p className="mt-1 text-sm text-ink-soft">Core modules stay enabled to keep your ledger consistent. Dependent modules adjust automatically.</p>
          </div>
          <div className="space-y-2.5">
            {MODULE_CODES.map((code) => {
              const def = MODULES[code];
              const on = enabledModules.includes(code);
              const blockedBy = MODULE_CODES.filter((m) => enabledModules.includes(m) && MODULES[m].requires.includes(code));
              const locked = Boolean(def.core || (on && blockedBy.length > 0));
              return (
                <div
                  key={code}
                  className={`flex items-start justify-between gap-4 rounded-2xl border p-4 transition ${
                    on ? "border-[var(--primary)] bg-[var(--accent-soft)]/50" : "border-[var(--border)] bg-[var(--surface)]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink">{def.name}</span>
                      {def.core ? <span className="chip chip-grey">Core · always on</span> : null}
                      {on && blockedBy.length > 0 ? (
                        <span className="chip chip-amber">Needed by {blockedBy.map((b) => MODULES[b].name).join(", ")}</span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-soft">{def.blurb}</p>
                    {def.requires.length > 0 ? (
                      <p className="mt-1 text-[0.7rem] text-ink-faint">Requires: {def.requires.map((r) => MODULES[r].name).join(", ")}</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => toggleModule(code)}
                    aria-pressed={on}
                    className={`btn btn-sm shrink-0 ${on ? "btn-primary" : "btn-outline"}`}
                  >
                    {def.core ? "Required" : on ? "Enabled" : "Enable"}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Step 5: Branch & billing counter */}
      {step === 5 ? (
        <section className="fade-up space-y-4">
          <div>
            <h2 className="font-display text-2xl text-ink">Set up your main branch &amp; counter</h2>
            <p className="mt-1 text-sm text-ink-soft">Your first register is where cashiers open shifts and ring up sales. You can add more branches later in Settings.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ob-branch">Main branch name</label>
              <input id="ob-branch" className="field" value={branchName} onChange={(e) => setBranchName(e.target.value)} placeholder="Main branch" />
            </div>
            <div>
              <label className="label" htmlFor="ob-register">Primary register name</label>
              <input id="ob-register" className="field" value={registerName} onChange={(e) => setRegisterName(e.target.value)} placeholder="Counter 1" />
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-xs leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">Created automatically with this branch:</p>
            <ul className="mt-2 space-y-1">
              <li>• Place of supply set to {stateCode} · {stateLabel}</li>
              <li>• Tested roles (Owner, Manager, Cashier, Inventory, Purchasing, Accountant, Sales, Auditor)</li>
              <li>• Standard chart of accounts, April–March fiscal periods, and GST tax classes (0%, 5%, 12%, 18%, 28%, Exempt)</li>
            </ul>
          </div>
        </section>
      ) : null}

      {/* Step 6: Review & launch */}
      {step === 6 ? (
        <section className="fade-up space-y-4">
          <div>
            <h2 className="font-display text-2xl text-ink">Review &amp; launch</h2>
            <p className="mt-1 text-sm text-ink-soft">Everything is created atomically in one transaction. Signed in as {defaultName}.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="card-muted p-4">
              <p className="label">Business</p>
              <p className="text-base font-semibold text-ink">{name || "—"}</p>
              <p className="mt-1 text-xs text-ink-soft">
                Template: {selectedTemplate.name}
                <br />
                {[city, stateLabel, pincode].filter(Boolean).join(", ")}
                <br />
                Currency: {currency} · {timezone}
              </p>
            </div>
            <div className="card-muted p-4">
              <p className="label">Billing &amp; tax</p>
              <p className="text-base font-semibold text-ink">
                {isGstRegistered ? `GST Registered (${gstin})` : "Unregistered (Bills of supply)"}
              </p>
              <p className="mt-1 text-xs text-ink-soft">
                Pricing: {pricesIncludeTax ? "Tax-inclusive (MRP)" : "Tax-exclusive"}
                <br />
                Branch: {branchName || "Main branch"} · Register: {registerName || "Counter 1"}
              </p>
            </div>
            <div className="card-muted p-4 sm:col-span-2">
              <p className="label">Enabled modules</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {enabledModules.map((m) => (
                  <span key={m} className="chip chip-green">{MODULES[m].name}</span>
                ))}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {error ? (
        <div className="alert alert-error" role="alert">{error}</div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-5">
        <button type="button" onClick={prevStep} disabled={step === 1 || busy} className="btn btn-outline">
          <Icon name="arrowLeft" className="h-4 w-4" /> Back
        </button>
        {step < 6 ? (
          <button type="button" onClick={nextStep} className="btn btn-primary px-6">
            Continue <Icon name="arrow" className="h-4 w-4" />
          </button>
        ) : (
          <button type="submit" className="btn btn-primary px-6" disabled={busy}>
            {busy ? "Creating your business…" : "Create business & launch"}
          </button>
        )}
      </div>
    </form>
  );
}
