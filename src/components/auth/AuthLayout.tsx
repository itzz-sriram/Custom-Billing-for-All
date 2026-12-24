import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";

export default function AuthLayout({
  title,
  subtitle,
  children,
  aside,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="paper-grain min-h-screen">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <Image src="/icon.svg" width={34} height={34} alt="" className="rounded-xl" />
          <span className="font-display text-lg font-semibold tracking-tight text-ink">Universal Billing</span>
        </Link>
        <Link href="/help" className="text-sm text-ink-soft hover:text-ink">
          Help &amp; limits
        </Link>
      </header>
      <main className="mx-auto grid w-full max-w-6xl gap-8 px-5 pb-16 pt-4 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
        <div className={aside ? "fade-up" : "fade-up mx-auto w-full max-w-md lg:col-span-2"}>
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">Your workspace</p>
          <h1 className="mt-2 font-display text-4xl leading-tight text-ink">{title}</h1>
          {subtitle ? <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-soft">{subtitle}</p> : null}
          <div className="card mt-6 p-6 sm:p-7">{children}</div>
        </div>
        {aside ? <div className="fade-up">{aside}</div> : null}
      </main>
    </div>
  );
}
