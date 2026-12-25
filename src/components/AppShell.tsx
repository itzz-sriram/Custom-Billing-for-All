"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { apiRequest, errorMessage } from "@/lib/client";
import type { NavGroup } from "@/lib/nav";

type Props = {
  tenant: { name: string; slug: string; planName: string; roleName: string };
  user: { name: string; email: string };
  branch: { id: string; name: string };
  branches: { id: string; name: string }[];
  businessDate: string;
  nav: NavGroup[];
  children: ReactNode;
};

export default function AppShell({ tenant, user, branch, branches, businessDate, nav, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    setDrawer(false);
  }, [pathname]);

  const initials = tenant.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  const isActive = (href: string) =>
    href.endsWith("/dashboard") ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  async function switchBranch(id: string) {
    if (id === branch.id) return;
    setError(null);
    try {
      await apiRequest("/api/v1/session/branch", {
        method: "POST",
        tenantSlug: tenant.slug,
        body: { branchId: id },
      });
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function signOut() {
    setBusy(true);
    setError(null);
    try {
      await apiRequest("/api/v1/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  const sidebar = (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-4 py-5">
      <div className="flex items-start justify-between gap-3 px-1">
        <Link href={`/app/${tenant.slug}/dashboard`} className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--color-lime)] font-display text-base font-bold text-[var(--color-forest)]">
            {initials || "UB"}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-white">{tenant.name}</span>
            <span className="block truncate text-[0.68rem] text-white/50">
              {tenant.planName} · {tenant.roleName}
            </span>
          </span>
        </Link>
        <button
          type="button"
          className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white lg:hidden"
          onClick={() => setDrawer(false)}
          aria-label="Close menu"
        >
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex flex-1 flex-col gap-5" aria-label="Main navigation">
        {nav.map((group) => (
          <div key={group.label}>
            <div className="sidebar-label">{group.label}</div>
            <div className="mt-1.5 flex flex-col gap-0.5">
              {group.items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  data-active={isActive(item.href)}
                  className="sidebar-link"
                  aria-current={isActive(item.href) ? "page" : undefined}
                >
                  <Icon name={item.icon} className="h-[18px] w-[18px] shrink-0" />
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-[0.72rem] leading-relaxed text-white/60">
        <div className="mb-1 flex items-center gap-1.5 font-semibold text-white/85">
          <Icon name="shield" className="h-3.5 w-3.5" /> Billing is online-only
        </div>
        Offline sales are not enabled in this release. Nothing is queued on this device.
      </div>

      <div className="flex items-center justify-between gap-2 px-1 pb-1 text-[0.72rem] text-white/50">
        <Link href="/select-business" className="hover:text-white">
          Switch business
        </Link>
        <Link href="/help" className="inline-flex items-center gap-1 hover:text-white">
          <Icon name="help" className="h-3.5 w-3.5" /> Help &amp; limits
        </Link>
      </div>
    </div>
  );

  return (
    <div className="app-shell min-h-screen lg:grid lg:grid-cols-[264px_1fr]">
      <aside className="sidebar sticky top-0 hidden h-screen lg:block">{sidebar}</aside>

      {drawer ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setDrawer(false)}
          />
          <div className="sidebar relative h-full w-[272px] max-w-[85vw] shadow-2xl">{sidebar}</div>
        </div>
      ) : null}

      <div className="app-main flex min-w-0 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-[var(--color-line)] bg-[rgba(244,241,233,0.92)] backdrop-blur">
          <div className="flex items-center gap-2 px-4 py-2.5 sm:gap-3 sm:px-6 lg:px-8">
            <button
              type="button"
              className="btn btn-ghost btn-sm px-2 lg:hidden"
              onClick={() => setDrawer(true)}
              aria-label="Open menu"
            >
              <Icon name="menu" className="h-5 w-5" />
            </button>

            <div className="min-w-0 flex-1 lg:hidden">
              <div className="truncate text-sm font-semibold text-ink">{tenant.name}</div>
              <div className="truncate text-[0.68rem] text-ink-faint">{tenant.roleName}</div>
            </div>

            <div className="hidden flex-1 items-center gap-4 lg:flex">
              <label className="flex items-center gap-2">
                <span className="label mb-0">Branch</span>
                <select
                  className="field field-sm w-auto min-w-[170px]"
                  value={branch.id}
                  onChange={(event) => switchBranch(event.target.value)}
                  aria-label="Active branch"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="text-[0.78rem] text-ink-faint">
                Business day <span className="font-semibold text-ink-soft">{businessDate}</span>
              </div>
            </div>

            <span
              className={online ? "chip chip-green" : "chip chip-amber"}
              title={
                online
                  ? "Connected. Every sale is confirmed by the server."
                  : "You are offline. Billing is disabled until you reconnect."
              }
            >
              <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-[#1c7a4d]" : "bg-[var(--color-amber)]"}`} />
              {online ? "Online" : "Offline"}
            </span>

            <div className="hidden text-right sm:block">
              <div className="max-w-[150px] truncate text-xs font-semibold text-ink">{user.name}</div>
              <div className="text-[0.66rem] text-ink-faint">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={signOut}
              disabled={busy}
              className="btn btn-ghost btn-sm px-2.5"
              title="Sign out"
              aria-label="Sign out"
            >
              <Icon name="logout" className="h-4.5 w-4.5" />
            </button>
          </div>
          {error ? <div className="alert alert-error mx-4 mb-3 sm:mx-6 lg:mx-8">{error}</div> : null}
        </header>

        <main className="app-content mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>

        <footer className="no-print mt-auto px-4 pb-6 text-center text-[0.7rem] text-ink-faint sm:px-6 lg:px-8">
          Universal Billing · every total is computed and confirmed on the server. Management reports are not
          audited or filed statements.
        </footer>
      </div>
    </div>
  );
}
