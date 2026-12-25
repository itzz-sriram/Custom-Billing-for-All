"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { apiRequest, errorMessage } from "@/lib/client";
import type { NavGroup, NavItem } from "@/lib/nav";
import { useTheme } from "@/components/ThemeProvider";

type SearchHit = {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  href: string;
};

type Props = {
  tenant: {
    name: string;
    slug: string;
    planName: string;
    roleName: string;
    template?: string;
    logoDataUrl?: string | null;
    defaultSidebarCollapsed?: boolean;
  };
  user: { name: string; email: string };
  branch: { id: string; name: string };
  branches: { id: string; name: string }[];
  businesses?: { slug: string; name: string; roleName: string }[];
  businessDate: string;
  nav: NavGroup[];
  quickCreate?: NavItem[];
  children: ReactNode;
};

const COLLAPSE_KEY = "ub_sidebar_collapsed";
const FAV_PREFIX = "ub_nav_favs_";

export default function AppShell({
  tenant,
  user,
  branch,
  branches,
  businesses = [],
  businessDate,
  nav,
  quickCreate = [],
  children,
}: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(Boolean(tenant.defaultSidebarCollapsed));
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [favs, setFavs] = useState<string[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [bizOpen, setBizOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const storedCollapse = localStorage.getItem(COLLAPSE_KEY);
        if (storedCollapse === "1" || storedCollapse === "0") {
          setCollapsed(storedCollapse === "1");
        }
        const raw = localStorage.getItem(`${FAV_PREFIX}${tenant.slug}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setFavs(parsed.filter((x): x is string => typeof x === "string"));
        }
      } catch {
        // ignore storage errors
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [tenant.slug]);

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

  const [prevPathname, setPrevPathname] = useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setDrawer(false);
    setQuickOpen(false);
    setProfileOpen(false);
    setBizOpen(false);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setQuickOpen(false);
        setProfileOpen(false);
        setBizOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const data = await apiRequest<{ results: SearchHit[] }>(
          `/api/v1/search?q=${encodeURIComponent(searchQ)}`,
          { tenantSlug: tenant.slug },
        );
        if (!cancelled) setSearchHits(data.results ?? []);
      } catch {
        if (!cancelled) setSearchHits([]);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchOpen, searchQ, tenant.slug]);

  const allNavItems = useMemo(() => nav.flatMap((g) => g.items), [nav]);
  const favItems = useMemo(
    () => favs.map((href) => allNavItems.find((i) => i.href === href)).filter((x): x is NavItem => Boolean(x)),
    [favs, allNavItems],
  );

  function toggleCollapse() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

  function toggleFav(href: string) {
    setFavs((prev) => {
      const next = prev.includes(href) ? prev.filter((x) => x !== href) : [...prev, href].slice(0, 6);
      try {
        localStorage.setItem(`${FAV_PREFIX}${tenant.slug}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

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

  const isActive = (href: string) => {
    const clean = href.split("?")[0];
    if (href.includes("?")) return false;
    return clean.endsWith("/dashboard") ? pathname === clean : pathname === clean || pathname.startsWith(`${clean}/`);
  };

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

  function cycleTheme() {
    const next = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
    setTheme(next);
  }

  const mobileTabs = useMemo(() => {
    const picked: NavItem[] = [];
    for (const item of allNavItems) {
      if (picked.length >= 4) break;
      if (!item.href.includes("?")) picked.push(item);
    }
    return picked;
  }, [allNavItems]);

  const groupedHits = useMemo(() => {
    const map = new Map<string, SearchHit[]>();
    for (const h of searchHits) {
      const list = map.get(h.group) ?? [];
      list.push(h);
      map.set(h.group, list);
    }
    return Array.from(map.entries());
  }, [searchHits]);

  const renderSidebar = (isMobileDrawer: boolean) => {
    const mini = !isMobileDrawer && collapsed;
    return (
      <div className={`flex h-full flex-col gap-5 overflow-y-auto ${mini ? "px-2.5 py-4" : "px-3.5 py-4"}`}>
        <div className={`flex items-center ${mini ? "justify-center" : "justify-between gap-2 px-1"}`}>
          <Link
            href={`/app/${tenant.slug}/dashboard`}
            className={`flex min-w-0 items-center ${mini ? "" : "gap-2.5"}`}
            title={tenant.name}
          >
            {tenant.logoDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={tenant.logoDataUrl}
                alt={tenant.name}
                className="h-9 w-9 shrink-0 rounded-xl bg-white object-cover"
              />
            ) : (
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--accent)] font-display text-sm font-bold text-[var(--accent-ink)]">
                {initials || "UB"}
              </span>
            )}
            {!mini ? (
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-white">{tenant.name}</span>
                <span className="block truncate text-[0.67rem] text-white/55">
                  {tenant.planName} · {tenant.roleName}
                </span>
              </span>
            ) : null}
          </Link>
          {isMobileDrawer ? (
            <button
              type="button"
              className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
              onClick={() => setDrawer(false)}
              aria-label="Close menu"
            >
              <Icon name="close" className="h-4 w-4" />
            </button>
          ) : !mini ? (
            <button
              type="button"
              className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white"
              onClick={toggleCollapse}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <Icon name="collapse" className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {mini ? (
          <button
            type="button"
            className="mx-auto rounded-lg p-1.5 text-white/55 hover:bg-white/10 hover:text-white"
            onClick={toggleCollapse}
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <Icon name="expand" className="h-4 w-4" />
          </button>
        ) : null}

        <nav className="flex flex-1 flex-col gap-4" aria-label="Main navigation">
          {!mini && favItems.length > 0 ? (
            <div>
              <div className="sidebar-label">Favourites</div>
              <div className="mt-1 flex flex-col gap-0.5">
                {favItems.map((item) => (
                  <Link
                    key={`fav:${item.href}`}
                    href={item.href}
                    data-active={isActive(item.href)}
                    className="sidebar-link"
                  >
                    <Icon name={item.icon} className="h-[17px] w-[17px] shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {nav.map((group) => (
            <div key={group.label}>
              {!mini ? <div className="sidebar-label">{group.label}</div> : null}
              <div className="mt-1 flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const active = isActive(item.href);
                  const starred = favs.includes(item.href);
                  return (
                    <div key={item.href} className="group relative flex items-center">
                      <Link
                        href={item.href}
                        data-active={active}
                        className={`sidebar-link w-full ${mini ? "justify-center px-0" : "pr-8"}`}
                        aria-current={active ? "page" : undefined}
                        title={mini ? item.label : undefined}
                      >
                        <Icon name={item.icon} className="h-[18px] w-[18px] shrink-0" />
                        {!mini ? <span className="truncate">{item.label}</span> : null}
                      </Link>
                      {!mini && !item.href.includes("?") ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            toggleFav(item.href);
                          }}
                          title={starred ? "Remove from favourites" : "Pin to favourites"}
                          aria-label={starred ? `Unpin ${item.label}` : `Pin ${item.label}`}
                          className={`absolute right-1.5 rounded p-1 transition ${
                            starred
                              ? active
                                ? "text-[var(--accent-ink)] opacity-90"
                                : "text-[var(--accent)] opacity-90"
                              : "text-white/40 opacity-0 hover:text-white group-hover:opacity-100 focus:opacity-100"
                          }`}
                        >
                          <Icon name="star" className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {!mini ? (
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-[0.71rem] leading-relaxed text-white/60">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-white/85">
              <Icon name="shield" className="h-3.5 w-3.5" /> Live server billing
            </div>
            Every sale is validated and saved on the server. Offline billing is not enabled.
          </div>
        ) : null}

        <div className={`flex items-center ${mini ? "flex-col gap-2" : "justify-between gap-2 px-1"} pb-1 text-[0.72rem] text-white/55`}>
          <Link href="/select-business" className="hover:text-white" title="Switch business">
            {mini ? <Icon name="building" className="h-4 w-4" /> : "Switch business"}
          </Link>
          <Link href="/help" className="inline-flex items-center gap-1 hover:text-white" title="Help & limits">
            <Icon name="help" className="h-3.5 w-3.5" /> {!mini ? "Help" : null}
          </Link>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`app-shell min-h-screen transition-[grid-template-columns] duration-200 ${
        collapsed ? "lg:grid lg:grid-cols-[72px_1fr]" : "lg:grid lg:grid-cols-[260px_1fr]"
      }`}
    >
      <aside className="sidebar sticky top-0 hidden h-screen lg:block">{renderSidebar(false)}</aside>

      {drawer ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setDrawer(false)}
          />
          <div className="sidebar relative h-full w-[276px] max-w-[85vw] shadow-2xl">{renderSidebar(true)}</div>
        </div>
      ) : null}

      <div className="app-main flex min-w-0 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface-header)] backdrop-blur-md">
          <div className="flex items-center gap-2 px-3 py-2 sm:gap-3 sm:px-6 lg:px-8">
            <button
              type="button"
              className="btn btn-ghost btn-icon lg:hidden"
              onClick={() => setDrawer(true)}
              aria-label="Open menu"
            >
              <Icon name="menu" className="h-5 w-5" />
            </button>

            {/* Business switcher */}
            <div className="relative hidden md:block">
              <button
                type="button"
                className="btn btn-outline btn-sm max-w-[200px]"
                onClick={() => {
                  setBizOpen((v) => !v);
                  setQuickOpen(false);
                  setProfileOpen(false);
                }}
                aria-expanded={bizOpen}
                aria-label="Switch business"
              >
                <Icon name="building" className="h-3.5 w-3.5 shrink-0 text-ink-faint" />
                <span className="truncate">{tenant.name}</span>
                <Icon name="chevronDown" className="h-3.5 w-3.5 shrink-0 text-ink-faint" />
              </button>
              {bizOpen ? (
                <div className="absolute left-0 top-full z-40 mt-2 w-64 rounded-2xl bg-[var(--surface)] p-2 shadow-[var(--shadow-pop)]">
                  <p className="px-2.5 py-1.5 text-[0.65rem] font-bold uppercase tracking-[0.1em] text-ink-faint">
                    Your businesses
                  </p>
                  <div className="max-h-56 space-y-0.5 overflow-y-auto">
                    {businesses.length > 0 ? (
                      businesses.map((b) => (
                        <Link
                          key={b.slug}
                          href={`/app/${b.slug}/dashboard`}
                          className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-sm hover:bg-[var(--surface-hover)] ${
                            b.slug === tenant.slug ? "bg-[var(--accent-soft)] font-semibold text-ink" : "text-ink-soft"
                          }`}
                        >
                          <span className="truncate">{b.name}</span>
                          <span className="ml-2 text-[0.68rem] text-ink-faint">{b.roleName}</span>
                        </Link>
                      ))
                    ) : (
                      <div className="px-2.5 py-2 text-xs text-ink-faint">{tenant.name}</div>
                    )}
                  </div>
                  <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
                    <Link
                      href="/onboarding"
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--surface-hover)]"
                    >
                      <Icon name="plus" className="h-3.5 w-3.5" /> Create another business
                    </Link>
                    <Link
                      href="/select-business"
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs text-ink-soft hover:bg-[var(--surface-hover)]"
                    >
                      <Icon name="grid" className="h-3.5 w-3.5" /> All workspaces
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Branch switcher */}
            <label className="hidden items-center gap-1.5 xl:flex">
              <span className="sr-only">Active branch</span>
              <select
                className="field field-sm w-auto min-w-[140px] max-w-[190px]"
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

            {/* Mobile title */}
            <div className="min-w-0 flex-1 md:hidden">
              <div className="truncate text-sm font-semibold text-ink">{tenant.name}</div>
              <div className="truncate text-[0.68rem] text-ink-faint">{branch.name}</div>
            </div>

            {/* Global search trigger */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="btn btn-outline btn-sm ml-auto hidden min-w-[200px] justify-between text-ink-faint sm:flex lg:min-w-[240px]"
              aria-label="Search workspace"
            >
              <span className="flex items-center gap-2">
                <Icon name="search" className="h-3.5 w-3.5" />
                <span className="font-normal">Search…</span>
              </span>
              <kbd className="kbd">Ctrl K</kbd>
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="btn btn-ghost btn-icon sm:hidden"
              aria-label="Search workspace"
            >
              <Icon name="search" className="h-4.5 w-4.5" />
            </button>

            {/* Quick create */}
            {quickCreate.length > 0 ? (
              <div className="relative">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setQuickOpen((v) => !v);
                    setProfileOpen(false);
                    setBizOpen(false);
                  }}
                  aria-expanded={quickOpen}
                  aria-label="Quick create"
                >
                  <Icon name="plus" className="h-4 w-4" />
                  <span className="hidden sm:inline">New</span>
                </button>
                {quickOpen ? (
                  <div className="absolute right-0 top-full z-40 mt-2 w-56 rounded-2xl bg-[var(--surface)] p-2 shadow-[var(--shadow-pop)]">
                    <p className="px-2.5 py-1.5 text-[0.65rem] font-bold uppercase tracking-[0.1em] text-ink-faint">
                      Quick create
                    </p>
                    {quickCreate.map((item) => (
                      <Link
                        key={item.href + item.label}
                        href={item.href}
                        className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-ink hover:bg-[var(--surface-hover)]"
                      >
                        <Icon name={item.icon} className="h-4 w-4 text-ink-faint" />
                        <span>{item.label}</span>
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Connection badge */}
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

            {/* Theme toggle */}
            <button
              type="button"
              onClick={cycleTheme}
              className="btn btn-ghost btn-icon"
              title={`Theme: ${theme} (click to switch)`}
              aria-label={`Switch theme (current: ${theme})`}
            >
              <Icon name={theme === "dark" ? "moon" : theme === "system" ? "monitor" : "sun"} className="h-4 w-4" />
            </button>

            {/* Profile menu */}
            <div className="relative">
              <button
                type="button"
                className="flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] py-1 pl-1 pr-2.5 text-left hover:bg-[var(--surface-hover)]"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setQuickOpen(false);
                  setBizOpen(false);
                }}
                aria-expanded={profileOpen}
                aria-label="Account menu"
              >
                <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--primary)] text-[0.68rem] font-bold text-white">
                  {userInitials || "U"}
                </span>
                <span className="hidden max-w-[100px] truncate text-xs font-semibold text-ink lg:inline">
                  {user.name.split(" ")[0]}
                </span>
              </button>
              {profileOpen ? (
                <div className="absolute right-0 top-full z-40 mt-2 w-60 rounded-2xl bg-[var(--surface)] p-2 shadow-[var(--shadow-pop)]">
                  <div className="border-b border-[var(--border-subtle)] px-2.5 pb-2.5 pt-1.5">
                    <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                    <p className="truncate text-xs text-ink-faint">{user.email}</p>
                    <p className="mt-1 text-[0.68rem] text-ink-faint">
                      {tenant.roleName} · Day {businessDate}
                    </p>
                  </div>
                  <div className="py-1">
                    <Link
                      href={`/app/${tenant.slug}/settings?tab=appearance`}
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm text-ink hover:bg-[var(--surface-hover)]"
                    >
                      <Icon name="palette" className="h-4 w-4 text-ink-faint" /> Appearance
                    </Link>
                    <Link
                      href="/help"
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm text-ink hover:bg-[var(--surface-hover)]"
                    >
                      <Icon name="help" className="h-4 w-4 text-ink-faint" /> Help &amp; limits
                    </Link>
                    <Link
                      href="/select-business"
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm text-ink hover:bg-[var(--surface-hover)]"
                    >
                      <Icon name="building" className="h-4 w-4 text-ink-faint" /> Switch business
                    </Link>
                  </div>
                  <div className="border-t border-[var(--border-subtle)] pt-1">
                    <button
                      type="button"
                      onClick={signOut}
                      disabled={busy}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-sm font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"
                    >
                      <Icon name="logout" className="h-4 w-4" />
                      {busy ? "Signing out…" : "Sign out"}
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

        <footer className="no-print mt-auto hidden px-4 pb-6 text-center text-[0.7rem] text-ink-faint sm:px-6 lg:block lg:px-8">
          Universal Billing · every total is computed and confirmed on the server. Management reports are not audited or
          filed statements.
        </footer>
      </div>

      {/* Mobile bottom quick navigation */}
      <nav
        aria-label="Mobile quick navigation"
        className="no-print fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 backdrop-blur-md lg:hidden"
      >
        {mobileTabs.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-w-[56px] flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[0.65rem] font-semibold transition ${
                active ? "bg-[var(--accent-soft)] text-[var(--primary)]" : "text-ink-faint"
              }`}
            >
              <Icon name={item.icon} className="h-4.5 w-4.5" />
              <span className="max-w-[68px] truncate">{item.label.split(" ")[0]}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setDrawer(true)}
          className="flex min-w-[56px] flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[0.65rem] font-semibold text-ink-faint"
        >
          <Icon name="menu" className="h-4.5 w-4.5" />
          <span>More</span>
        </button>
      </nav>

      {/* Global Search Modal */}
      {searchOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--surface-overlay)] px-4 pt-[10vh] backdrop-blur-sm">
          <button
            type="button"
            className="absolute inset-0"
            aria-label="Close search"
            onClick={() => setSearchOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Global search"
            className="relative w-full max-w-xl overflow-hidden rounded-2xl bg-[var(--surface)] shadow-[var(--shadow-pop)]"
          >
            <div className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3">
              <Icon name="search" className="h-4.5 w-4.5 shrink-0 text-ink-faint" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search pages, products, customers, suppliers, invoices…"
                className="w-full bg-transparent text-sm text-ink placeholder:text-[var(--text-placeholder)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="kbd cursor-pointer hover:text-ink"
              >
                Esc
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-2">
              {searchLoading ? (
                <div className="px-3 py-6 text-center text-sm text-ink-faint">Searching…</div>
              ) : groupedHits.length === 0 ? (
                <div className="px-3 py-8 text-center text-sm text-ink-faint">
                  No matching pages or records found for &ldquo;{searchQ}&rdquo;.
                </div>
              ) : (
                groupedHits.map(([group, hits]) => (
                  <div key={group} className="mb-2 last:mb-0">
                    <p className="px-3 py-1 text-[0.65rem] font-bold uppercase tracking-[0.1em] text-ink-faint">
                      {group}
                    </p>
                    {hits.map((hit) => (
                      <Link
                        key={hit.id}
                        href={hit.href}
                        onClick={() => setSearchOpen(false)}
                        className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm hover:bg-[var(--surface-hover)]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-ink">{hit.title}</p>
                          {hit.subtitle ? <p className="truncate text-xs text-ink-faint">{hit.subtitle}</p> : null}
                        </div>
                        <Icon name="chevron" className="h-4 w-4 shrink-0 text-ink-faint" />
                      </Link>
                    ))}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
