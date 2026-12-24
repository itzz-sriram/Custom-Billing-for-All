"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiRequest, errorMessage } from "@/lib/client";

const DEMO_ACCOUNTS = [
  { label: "Retail owner", email: "owner@aranretail.demo", note: "Full access · loans, settings, approvals" },
  { label: "Retail cashier", email: "cashier@aranretail.demo", note: "POS only · cannot approve credit or see cost" },
  { label: "Retail accountant", email: "accountant@aranretail.demo", note: "Books, period close, refunds, exports" },
  { label: "Food owner", email: "owner@kovaitiffin.demo", note: "Inclusive-price menu billing tenant" },
  { label: "Food cashier", email: "cashier@kovaitiffin.demo", note: "POS for the tiffin counter" },
  { label: "Platform admin", email: "admin@universalbilling.demo", note: "Tenant console only · no invoice browsing" },
];
const DEMO_PASSWORD = "Demo@2025";

export default function LoginForm({ next, showDemo }: { next?: string; showDemo: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await apiRequest<{ next?: string }>("/api/v1/auth/login", {
        method: "POST",
        body: { email, password },
      });
      const target = next && next.startsWith("/") ? next : data.next ?? "/select-business";
      router.push(target);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div>
          <label className="label" htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            className="field"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@business.in"
          />
        </div>
        <div>
          <label className="label" htmlFor="login-password">
            Password
          </label>
          <input
            id="login-password"
            className="field"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
          />
        </div>
        {error ? (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        ) : null}
        <button type="submit" className="btn btn-primary w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-soft">
        New to Universal Billing?{" "}
        <Link href="/register" className="link">
          Create an account
        </Link>
      </p>

      {showDemo ? (
        <div className="mt-7 rounded-2xl border border-[var(--color-line)] bg-[#fbf8f1] p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">
              Demo environment · fictional data
            </p>
            <span className="chip chip-lime">Demo@2025</span>
          </div>
          <p className="mt-2 text-[0.76rem] leading-relaxed text-ink-faint">
            Two fictional businesses are pre-loaded with sales, stock, purchases and closed-loop books. Tap an
            account to fill the form. Disable these hints with <code className="mono">UB_DEMO_MODE=0</code>.
          </p>
          <div className="mt-3 grid gap-1.5">
            {DEMO_ACCOUNTS.map((account) => (
              <button
                key={account.email}
                type="button"
                className="flex items-center justify-between gap-3 rounded-xl border border-transparent bg-white px-3 py-2 text-left text-sm transition hover:border-[var(--color-line)] hover:bg-white"
                onClick={() => {
                  setEmail(account.email);
                  setPassword(DEMO_PASSWORD);
                  setError(null);
                }}
              >
                <span>
                  <span className="block font-semibold text-ink">{account.label}</span>
                  <span className="block text-[0.7rem] text-ink-faint">{account.note}</span>
                </span>
                <span className="mono hidden text-[0.68rem] text-ink-faint sm:block">{account.email}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
