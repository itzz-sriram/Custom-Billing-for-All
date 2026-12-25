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
        {description ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-soft">{description}</p> : null}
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
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "plain" | "dark" | "lime";
}) {
  const skin =
    tone === "dark"
      ? "bg-[var(--ub-accent)] text-white border-transparent"
      : tone === "lime"
        ? "bg-[var(--ub-highlight-soft)] border-[var(--ub-line)]"
        : "bg-[var(--ub-surface)] border-[var(--ub-line)]";
  return (
    <div className={`rounded-2xl border p-4 shadow-[var(--ub-shadow-card)] transition-transform ${skin}`}>
      <p
        className={`text-[0.66rem] font-bold uppercase tracking-[0.12em] ${
          tone === "dark" ? "text-white/70" : "text-ink-faint"
        }`}
      >
        {label}
      </p>
      <p className="num mt-2 text-[1.5rem] font-semibold leading-none tracking-tight sm:text-[1.6rem]">{value}</p>
      {hint ? (
        <p className={`mt-2 text-[0.73rem] leading-snug ${tone === "dark" ? "text-white/70" : "text-ink-faint"}`}>{hint}</p>
      ) : null}
    </div>
  );
}

export type ChipTone = "green" | "lime" | "amber" | "red" | "grey" | "dark";

export function Chip({ children, tone = "grey" }: { children: ReactNode; tone?: ChipTone }) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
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
  return <div className={`alert alert-${tone} ${className}`}>{children}</div>;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--ub-line-strong)] bg-[var(--ub-surface-2)] px-6 py-10 text-center">
      <p className="font-display text-xl text-ink">{title}</p>
      {description ? <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-soft">{description}</p> : null}
      {action ? <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div> : null}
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
    <div className="flex items-start justify-between gap-4 border-b border-[var(--ub-line-subtle)] py-2 text-sm last:border-b-0">
      <dt className="text-ink-faint">{label}</dt>
      <dd className="text-right font-medium text-ink">{children}</dd>
    </div>
  );
}

export function Skeleton({ className = "h-5 w-full" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="w-full" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--ub-line-subtle)]">
        <div
          className="h-full rounded-full bg-[var(--ub-accent)] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  label,
  description,
  id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  description?: string;
  id?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className={`min-w-0 flex-1 ${disabled ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
        <span className="block text-sm font-semibold text-ink">{label}</span>
        {description ? <span className="mt-0.5 block text-[0.76rem] leading-snug text-ink-faint">{description}</span> : null}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? "border-[var(--ub-accent)] bg-[var(--ub-accent)]"
            : "border-[var(--ub-line-strong)] bg-[var(--ub-surface-2)]"
        } ${disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer"}`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}
