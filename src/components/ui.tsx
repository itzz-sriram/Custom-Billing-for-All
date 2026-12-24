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
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">{eyebrow}</p>
        ) : null}
        <h1 className="mt-1 font-display text-3xl leading-tight text-ink sm:text-[2.15rem]">{title}</h1>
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
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "plain" | "dark" | "lime";
}) {
  const skin =
    tone === "dark"
      ? "bg-[var(--color-forest)] text-white border-transparent"
      : tone === "lime"
        ? "bg-[var(--color-lime-soft)] border-[#dbe7b4]"
        : "bg-white";
  return (
    <div className={`rounded-2xl border border-[var(--color-line)] p-4 shadow-[0_18px_35px_-30px_rgba(20,33,27,0.5)] ${skin}`}>
      <p
        className={`text-[0.66rem] font-bold uppercase tracking-[0.12em] ${
          tone === "dark" ? "text-white/55" : "text-ink-faint"
        }`}
      >
        {label}
      </p>
      <p className="num mt-2 text-[1.55rem] font-semibold leading-none tracking-tight">{value}</p>
      {hint ? (
        <p className={`mt-2 text-[0.73rem] leading-snug ${tone === "dark" ? "text-white/55" : "text-ink-faint"}`}>{hint}</p>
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
    <div className="rounded-2xl border border-dashed border-[var(--color-line)] bg-white/60 px-6 py-10 text-center">
      <p className="font-display text-xl text-ink">{title}</p>
      {description ? <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-soft">{description}</p> : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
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
    <div className="flex items-start justify-between gap-4 border-b border-[#efebe2] py-2 text-sm last:border-b-0">
      <dt className="text-ink-faint">{label}</dt>
      <dd className="text-right font-medium text-ink">{children}</dd>
    </div>
  );
}
