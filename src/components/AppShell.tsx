"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import GlobalSearch from "@/components/GlobalSearch";
import { ThemeQuickToggle } from "@/components/ThemeProvider";
import { apiRequest, errorMessage } from "@/lib/client";
import type { NavGroup } from "@/lib/nav";
import { DEFAULT_PREFERENCES, tenantPrefKey, type UiPreferences } from "@/lib/preferences";

export type QuickAction = { href: string; label: string; icon: string; description: string };

type Props = {
  tenant: { name: string; slug: string; planName: string; roleName: string };
  user: { name: string; email: string };
  branch: { id: string; name: string };
  branches: { id: string; name: string }[];
  businessDate: string;
  nav: NavGroup[];
  quickActions?: QuickAction[];
  children: ReactNode;
};

export default function AppShell({
  tenant,
  user,
  branch,
  branches,
  businessDate,
  nav,
  quickActions = [],
  children,
}: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const quickRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const prefStorageKey = tenantPrefKey(user.email, tenant.slug);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(prefStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<UiPreferences>;
        queueMicrotask(() => {
          if (typeof parsed.sidebarCollapsed === "boolean") setCollapsed(parsed.sidebarCollapsed);
          if (Array.isArray(parsed.favorites)) setFavorites(parsed.favorites.filter((f): f is string => typeof f === "string"));
        });
      }
    } catch {
      // ignore storage errors
    }
  }, [prefStorageKey]);

  const updateTenantPrefs = (patch: Partial<UiPreferences>) => {
    try {
      const raw = localStorage.getItem(prefStorageKey);
      const prev = raw ? (JSON.parse(raw) as Partial<UiPreferences>) : DEFAULT_PREFERENCES;
      localStorage.setItem(prefStorageKey, JSON.stringify({ ...DEFAULT_PREFERENCES, ...prev, ...patch }));
    } catch {
      // ignore storage errors
    }
  };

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
    queueMicrotask(() => {
      setDrawer(false);
      setQuickOpen(false);
      setProfileOpen(false);
    });
  }, [pathname]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    }
    function onPointerDown(event: MouseEvent) {
      if (quickRef.current && !quickRef.current.contains(event.target as Node)) setQuickOpen(false);
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) setProfileOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, []);

  const initials = tenant.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  const userInitials = user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  const isActive = (href: string) =>
    href.endsWith("/dashboard") ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  const flatNavItems = useMemo(() => nav.flatMap((g) => g.items), [nav]);
  const favoriteItems = useMemo(
    () => flatNavItems.filter((item) => favorites.includes(item.href)),
    [flatNavItems, favorites],
  );

  function toggleFavorite(href: string) {
    setFavorites((prev) => {
      const next = prev.includes(href) ? prev.filter((f) => f !== href) : [...prev, href];
      updateTenantPrefs({ favorites: next });
      return next;
    });
  }

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      updateTenantPrefs({ sidebarCollapsed: next });
      return next;
    });
  }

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

  // Mobile bottom nav picks up to 4 top priority screens allowed for this actor
  const mobilePrimary = useMemo(() => {
    const wanted = ["/dashboard", "/pos", "/invoices", "/catalog"];
    const found = wanted
      .map((suffix) => flatNavItems.find((item) => item.href.endsWith(suffix)))
      .filter((x): x is (typeof flatNavItems)[number] => Boolean(x));
    return found.slice(0, 4);
  }, [flatNavItems]);

  const renderSidebar = (isCompactRail: boolean) => (
    <div className={`flex h-full flex-col gap-5 overflow-y-auto py-4 ${isCompactRail ? "px-2" : "px-3.5"}`}>
      <div className={`flex items-center ${isCompactRail ? "justify-center" : "justify-between gap-2 px-1"}`}>
        <Link
          href={`/app/${tenant.slug}/dashboard`}
          className="flex min-w-0 items-center gap-2.5"
          title={isCompactRail ? tenant.name : undefined}
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--ub-highlight)] font-display text-sm font-bold text-[var(--ub-highlight-ink)]">
            {initials || "UB"}
          </span>
          {!isCompactRail ? (
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-white">{tenant.name}</span>
              <span className="block truncate text-[0.68rem] text-white/55">
                {tenant.roleName} · {tenant.planName}
              </span>
            </span>
          ) : null}
        </Link>
        {!isCompactRail ? (
          <button
            type="button"
            className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white lg:hidden"
            onClick={() => setDrawer(false)}
            aria-label="Close menu"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {!isCompactRail ? (
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3 py-2 text-left text-[0.78rem] text-white/65 transition hover:bg-white/[0.1] hover:text-white"
        >
          <span className="flex items-center gap-2">
            <Icon name="search" className="h-3.5 w-3.5" />
            Search…
          </span>
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[0.62rem] font-semibold text-white/60">Ctrl K</kbd>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="mx-auto grid h-9 w-9 place-items-center rounded-xl border border-white/12 bg-white/[0.06] text-white/75 hover:bg-white/[0.12] hover:text-white"
          title="Search (Ctrl+K)"
          aria-label="Search workspace"
        >
          <Icon name="search" className="h-4 w-4" />
        </button>
      )}

      <nav className="flex flex-1 flex-col gap-4" aria-label="Main navigation">
        {favoriteItems.length > 0 ? (
          <div>
            {!isCompactRail ? <div className="sidebar-label">Pinned</div> : null}
            <div className="mt-1 flex flex-col gap-0.5">
              {favoriteItems.map((item) => (
                <Link
                  key={`fav-${item.href}`}
                  href={item.href}
                  data-active={isActive(item.href)}
                  title={isCompactRail ? item.label : undefined}
                  className={`sidebar-link ${isCompactRail ? "justify-center px-0" : ""}`}
                >
                  <Icon name={item.icon} className="h-[18px] w-[18px] shrink-0" />
                  {!isCompactRail ? <span className="truncate">{item.label}</span> : null}
                </Link>
              ))}
            </div>
          </div>
        ) : null}

        {nav.map((group) => (
          <div key={group.label}>
            {!isCompactRail ? <div className="sidebar-label">{group.label}</div> : null}
            <div className="mt-1 flex flex-col gap-0.5">
              {group.items.map((item) => {
                const pinned = favorites.includes(item.href);
                return (
                  <div key={item.href} className="group relative flex items-center">
                    <Link
                      href={item.href}
                      data-active={isActive(item.href)}
                      title={isCompactRail ? item.label : undefined}
                      className={`sidebar-link flex-1 ${isCompactRail ? "justify-center px-0" : "pr-8"}`}
                      aria-current={isActive(item.href) ? "page" : undefined}
                    >
                      <Icon name={item.icon} className="h-[18px] w-[18px] shrink-0" />
                      {!isCompactRail ? <span className="truncate">{item.label}</span> : null}
                    </Link>
                    {!isCompactRail ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          toggleFavorite(item.href);
                        }}
                        aria-label={pinned ? `Unpin ${item.label}` : `Pin ${item.label}`}
                        title={pinned ? "Unpin from top" : "Pin to top"}
                        className={`absolute right-1.5 rounded p-1 transition ${
                          pinned
                            ? "text-amber-300 opacity-100"
                            : "text-white/40 opacity-0 hover:text-white group-hover:opacity-100"
                        } ${isActive(item.href) ? "!text-[var(--ub-highlight-ink)]/70" : ""}`}
                      >
                        <Icon name="star" className="h-3 w-3" />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {!isCompactRail ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-[0.7rem] leading-relaxed text-white/60">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-white/85">
            <Icon name="shield" className="h-3.5 w-3.5" /> Online billing only
          </div>
          Offline sales are disabled in this release. Nothing is queued locally.
        </div>
      ) : null}

      <div className={`flex ${isCompactRail ? "flex-col items-center gap-2" : "items-center justify-between gap-2 px-1"} pb-1 text-[0.72rem] text-white/55`}>
        <Link href="/select-business" className="inline-flex items-center gap-1 hover:text-white" title="Switch business">
          <Icon name="building" className="h-3.5 w-3.5" />
          {!isCompactRail ? <span>Switch</span> : null}
        </Link>
        <Link href="/help" className="inline-flex items-center gap-1 hover:text-white" title="Help & limits">
          <Icon name="help" className="h-3.5 w-3.5" />
          {!isCompactRail ? <span>Help</span> : null}
        </Link>
        <button
          type="button"
          onClick={toggleCollapsed}
          className="hidden items-center justify-center rounded-lg p-1 text-white/55 hover:bg-white/10 hover:text-white lg:inline-flex"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <Icon name="sidebar" className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={`app-shell min-h-screen transition-[grid-template-columns] duration-200 ${
        collapsed ? "lg:grid lg:grid-cols-[72px_1fr]" : "lg:grid lg:grid-cols-[260px_1fr]"
      }`}
    >
      <aside className="sidebar sticky top-0 hidden h-screen lg:block">{renderSidebar(collapsed)}</aside>

      {drawer ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setDrawer(false)}
          />
          <div className="sidebar relative h-full w-[276px] max-w-[85vw] shadow-2xl">{renderSidebar(false)}</div>
        </div>
      ) : null}

      <div className="app-main flex min-w-0 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-[var(--ub-line)] bg-[var(--ub-header-bg)] backdrop-blur-md">
          <div className="flex items-center gap-2 px-3.5 py-2 sm:gap-2.5 sm:px-6 lg:px-8">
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
              <div className="truncate text-[0.68rem] text-ink-faint">{branch.name} · {tenant.roleName}</div>
            </div>

            <div className="hidden flex-1 items-center gap-3 lg:flex">
              <label className="flex items-center gap-2">
                <span className="label mb-0">Branch</span>
                <select
                  className="field field-sm w-auto min-w-[160px]"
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
              <div className="hidden text-[0.76rem] text-ink-faint xl:block">
                Business day <span className="font-semibold text-ink-soft">{businessDate}</span>
              </div>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="ml-auto flex max-w-xs items-center gap-2 rounded-full border border-[var(--ub-line)] bg-[var(--ub-surface)] px-3.5 py-1.5 text-[0.78rem] text-ink-faint transition hover:border-[var(--ub-line-strong)] hover:text-ink"
              >
                <Icon name="search" className="h-3.5 w-3.5" />
                <span>Search…</span>
                <kbd className="ml-2 rounded bg-[var(--ub-surface-2)] px-1.5 py-0.5 text-[0.62rem] font-semibold">Ctrl K</kbd>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="btn btn-ghost btn-sm px-2 lg:hidden"
              aria-label="Search workspace"
            >
              <Icon name="search" className="h-4.5 w-4.5" />
            </button>

            {quickActions.length > 0 ? (
              <div className="relative" ref={quickRef}>
                <button
                  type="button"
                  onClick={() => setQuickOpen((v) => !v)}
                  className="btn btn-primary btn-sm px-3"
                  aria-expanded={quickOpen}
                  aria-haspopup="menu"
                >
                  <Icon name="plus" className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New</span>
                </button>
                {quickOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl border border-[var(--ub-line)] bg-[var(--ub-surface)] p-1.5 shadow-xl"
                  >
                    <p className="px-2.5 py-1.5 text-[0.64rem] font-bold uppercase tracking-[0.12em] text-ink-faint">
                      Quick create
                    </p>
                    {quickActions.map((action) => (
                      <Link
                        key={action.href}
                        href={action.href}
                        role="menuitem"
                        className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-[var(--ub-surface-hover)]"
                      >
                        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--ub-highlight-soft)] text-[var(--ub-accent)]">
                          <Icon name={action.icon} className="h-3.5 w-3.5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[0.82rem] font-semibold text-ink">{action.label}</span>
                          <span className="block text-[0.7rem] text-ink-faint">{action.description}</span>
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <ThemeQuickToggle />

            <span
              className={`hidden sm:inline-flex ${online ? "chip chip-green" : "chip chip-amber"}`}
              title={
                online
                  ? "Connected. Every sale is confirmed by the server."
                  : "You are offline. Billing is disabled until you reconnect."
              }
            >
              <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-[#1c7a4d]" : "bg-[var(--color-amber)]"}`} />
              {online ? "Online" : "Offline"}
            </span>

            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="flex items-center gap-2 rounded-full border border-[var(--ub-line)] bg-[var(--ub-surface)] p-1 pr-2.5 text-left transition hover:border-[var(--ub-line-strong)]"
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                aria-label="Account menu"
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--ub-accent)] text-[0.68rem] font-bold text-white">
                  {userInitials || "U"}
                </span>
                <span className="hidden max-w-[110px] truncate text-xs font-semibold text-ink sm:inline">
                  {user.name.split(" ")[0]}
                </span>
                <Icon name="chevronDown" className="hidden h-3.5 w-3.5 text-ink-faint sm:inline" />
              </button>

              {profileOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl border border-[var(--ub-line)] bg-[var(--ub-surface)] p-1.5 shadow-xl"
                >
                  <div className="border-b border-[var(--ub-line-subtle)] px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                    <p className="truncate text-[0.72rem] text-ink-faint">{user.email}</p>
                    <span className="chip chip-grey mt-1.5">{tenant.roleName}</span>
                  </div>
                  <div className="py-1">
                    <Link
                      href="/select-business"
                      role="menuitem"
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[0.82rem] text-ink-soft hover:bg-[var(--ub-surface-hover)] hover:text-ink"
                    >
                      <Icon name="building" className="h-4 w-4" /> Switch business
                    </Link>
                    <Link
                      href={`/app/${tenant.slug}/settings`}
                      role="menuitem"
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[0.82rem] text-ink-soft hover:bg-[var(--ub-surface-hover)] hover:text-ink"
                    >
                      <Icon name="settings" className="h-4 w-4" /> Settings &amp; appearance
                    </Link>
                    <Link
                      href="/help"
                      role="menuitem"
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[0.82rem] text-ink-soft hover:bg-[var(--ub-surface-hover)] hover:text-ink"
                    >
                      <Icon name="help" className="h-4 w-4" /> Help &amp; limits
                    </Link>
                  </div>
                  <div className="border-t border-[var(--ub-line-subtle)] pt-1">
                    <button
                      type="button"
                      onClick={signOut}
                      disabled={busy}
                      role="menuitem"
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[0.82rem] font-medium text-[var(--ub-danger)] hover:bg-[var(--ub-danger-soft)]"
                    >
                      <Icon name="logout" className="h-4 w-4" /> {busy ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
          {error ? <div className="alert alert-error mx-4 mb-3 sm:mx-6 lg:mx-8">{error}</div> : null}
        </header>

        <main className="app-content mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 pb-24 sm:px-6 lg:px-8 lg:py-7 lg:pb-8">
          {children}
        </main>

        <footer className="no-print mt-auto hidden px-4 pb-6 text-center text-[0.7rem] text-ink-faint lg:block lg:px-8">
          Universal Billing · every total is computed and confirmed on the server. Management reports are not audited or filed statements.
        </footer>

        {/* Mobile bottom navigation bar */}
        <nav
          className="no-print fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--ub-line)] bg-[var(--ub-header-bg)] px-2 py-1.5 backdrop-blur-md lg:hidden"
          aria-label="Mobile quick navigation"
        >
          {mobilePrimary.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={`mob-${item.href}`}
                href={item.href}
                className={`flex min-w-[60px] flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[0.64rem] font-semibold transition ${
                  active ? "text-[var(--ub-accent)]" : "text-ink-faint"
                }`}
                aria-current={active ? "page" : undefined}
              >
                <Icon name={item.icon} className="h-5 w-5" />
                <span className="truncate">{item.label.split(" ")[0]}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawer(true)}
            className="flex min-w-[60px] flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[0.64rem] font-semibold text-ink-faint"
          >
            <Icon name="menu" className="h-5 w-5" />
            <span>More</span>
          </button>
        </nav>
      </div>

      <GlobalSearch tenantSlug={tenant.slug} nav={nav} open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
