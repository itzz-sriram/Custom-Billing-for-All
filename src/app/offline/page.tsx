import Link from "next/link";

export const metadata = { title: "Offline" };

export default function OfflinePage() {
  return (
    <main className="paper-grain grid min-h-screen place-items-center px-6">
      <div className="card w-full max-w-md p-8 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--color-forest)] text-[var(--color-lime)]">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M3 3l18 18" />
            <path d="M8 17h9a3.5 3.5 0 0 0 .9-6.9A5.5 5.5 0 0 0 7.2 8.3" />
            <path d="M5 9.5A4 4 0 0 0 6 17" />
          </svg>
        </span>
        <h1 className="mt-5 font-display text-3xl text-ink">You&apos;re offline</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">
          Universal Billing needs a server connection in this release. No sale has been recorded or charged
          while this page is showing, and nothing is queued on this device.
        </p>
        <p className="mt-3 text-xs leading-relaxed text-ink-faint">
          Reconnect, then try again. If the page does not reload, sign in again to refresh your session.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <a href="" className="btn btn-primary">Try again</a>
          <Link href="/help" className="btn btn-outline">Help &amp; limits</Link>
        </div>
      </div>
    </main>
  );
}
