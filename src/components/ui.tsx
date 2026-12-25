import Link from "next/link";
import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="no-print mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-ink-faint">{eyebrow}</p>
        ) : null}
        <h1 className="mt-1 font-display text-3xl leading-tight text-ink sm:text-[2.1rem]">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "plain",
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "plain" | "dark" | "lime";
  icon?: ReactNode;
}) {
  const skin =
    tone === "dark"
      ? "bg-[var(--primary)] text-white border-transparent"
      : tone === "lime"
        ? "bg-[var(--accent-soft)] border-[var(--border)] text-ink"
        : "bg-[var(--surface)] border-[var(--border)] text-ink";
  return (
    <div className={`rounded-2xl border p-4 shadow-[var(--shadow-card)] ${skin}`}>
      <div className="flex items-start justify-between gap-2">
        <p
          className={`text-[0.66rem] font-bold uppercase tracking-[0.11em] ${
            tone === "dark" ? "text-white/70" : "text-ink-faint"
          }`}
        >
          {label}
        </p>
        {icon ? <span className={tone === "dark" ? "text-white/70" : "text-ink-faint"}>{icon}</span> : null}
      </div>
      <p className="num mt-2 text-[1.55rem] font-semibold leading-none tracking-tight">{value}</p>
      {hint ? (
        <p className={`mt-2 text-[0.73rem] leading-snug ${tone === "dark" ? "text-white/70" : "text-ink-faint"}`}>{hint}</p>
      ) : null}
    </div>
  );
}

export type ChipTone = "green" | "lime" | "amber" | "red" | "grey" | "dark";

export function Chip({ children, tone = "grey", className = "" }: { children: ReactNode; tone?: ChipTone; className?: string }) {
  return <span className={`chip chip-${tone} ${className}`}>{children}</span>;
}

export function Notice({
  tone = "info",
  children,
  className = "",
}: {
  tone?: "info" | "warn" | "error" | "ok";
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`alert alert-${tone} ${className}`} role={tone === "error" ? "alert" : undefined}>
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-2)] px-6 py-10 text-center">
      {icon ? <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-[var(--surface)] text-ink-faint border border-[var(--border)]">{icon}</div> : null}
      <p className="font-display text-xl text-ink">{title}</p>
      {description ? <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-soft">{description}</p> : null}
      {action ? <div className="mt-5 flex justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function SectionTitle({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="font-display text-xl text-ink">{title}</h2>
        {description ? <p className="mt-1 max-w-2xl text-[0.8rem] leading-relaxed text-ink-faint">{description}</p> : null}
      </div>
      {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="link">
      {children}
    </Link>
  );
}

export function DefinitionRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] py-2 text-sm last:border-b-0">
      <dt className="text-ink-faint">{label}</dt>
      <dd className="text-right font-medium text-ink">{children}</dd>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function ProgressBar({ value, max = 100, label }: { value: number; max?: number; label?: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="w-full" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-2)] border border-[var(--border-subtle)]">
        <div
          className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
