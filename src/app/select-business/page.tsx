import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { listMembershipsForUser } from "@/lib/services/tenancy";
import { templateFor } from "@/lib/features";
import { Chip } from "@/components/ui";
import SignOutButton from "@/components/SignOutButton";
import { Icon } from "@/components/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Choose a business" };

export default async function SelectBusinessPage() {
  const user = await requireUser("/select-business");
  const memberships = await listMembershipsForUser(user.id);
  return (
    <div className="paper-grain min-h-screen">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-5 py-6 sm:px-8">
        <Link href="/" className="font-display text-lg font-semibold text-ink">Universal Billing</Link>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-ink-faint sm:inline">{user.email}</span>
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl px-5 pb-16 sm:px-8">
        <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">Step two</p>
        <h1 className="mt-1 font-display text-4xl leading-tight text-ink">Which business are you working on?</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">
          Each business is a separate tenant with its own invoices, stock, books and staff. You only see
          businesses where your membership is active. Switching clears the workspace context, so nothing leaks
          between tenants.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {memberships.map((m) => {
            const template = templateFor(m.template);
            const suspended = m.status !== "active";
            const inner = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-ink-faint">
                      {template.industryLabel} · {template.name}
                    </p>
                    <h2 className="mt-1 font-display text-2xl leading-tight text-ink">{m.name}</h2>
                  </div>
                  {suspended ? <Chip tone="red">Suspended</Chip> : <Chip tone="green">Active</Chip>}
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-[0.76rem]">
                  <Chip tone="grey">{m.roleName}</Chip>
                  <Chip tone="grey">Plan: {m.planCode === "growth" ? "Growth" : "Starter pilot"}</Chip>
                  <Chip tone="grey">{m.currency}</Chip>
                </div>
                <div className="mt-5 flex items-center justify-between border-t border-[#efebe2] pt-4 text-sm">
                  <span className="mono text-ink-faint">/app/{m.slug}</span>
                  {suspended ? (
                    <span className="text-ink-faint">Ask the platform team to reactivate</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-forest)]">
                      Open workspace <Icon name="arrow" className="h-4 w-4" />
                    </span>
                  )}
                </div>
              </>
            );
            const className = `card block p-6 transition ${
              suspended ? "opacity-70" : "hover:-translate-y-0.5 hover:border-[#c9c0af] hover:shadow-[0_30px_50px_-34px_rgba(20,33,27,0.5)]"
            }`;
            return suspended ? (
              <div key={m.tenantId} className={className}>{inner}</div>
            ) : (
              <Link key={m.tenantId} href={`/app/${m.slug}/dashboard`} className={className}>
                {inner}
              </Link>
            );
          })}

          <Link
            href="/onboarding"
            className="flex min-h-[206px] flex-col justify-between rounded-[1.1rem] border border-dashed border-[#c9c0af] bg-white/50 p-6 transition hover:border-[var(--color-forest)] hover:bg-white"
          >
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--color-lime-soft)] text-[var(--color-forest)]">
              <Icon name="plus" className="h-5 w-5" />
            </span>
            <span>
              <span className="block font-display text-2xl leading-tight text-ink">Set up another business</span>
              <span className="mt-1 block text-sm text-ink-faint">
                Onboarding takes a minute: template, branch, tax registration and you are billing.
              </span>
            </span>
          </Link>
        </div>

        {memberships.length === 0 ? (
          <div className="alert alert-info mt-6">
            Your login has no active business memberships yet. Create a business to begin, or ask an owner to
            invite your account. (Email invitations are not enabled in this release.)
          </div>
        ) : null}

        {user.isPlatformAdmin ? (
          <div className="card mt-8 flex flex-wrap items-center justify-between gap-4 border-[var(--color-forest)] bg-[var(--color-forest)] p-5 text-white">
            <div>
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-white/50">Platform console</p>
              <p className="mt-1 text-sm text-white/80">
                You are signed in as a platform administrator. The console handles tenants, plan metadata and
                support access records — it does not browse tenant invoices.
              </p>
            </div>
            <Link href="/platform" className="btn btn-lime btn-sm">
              Open console
            </Link>
          </div>
        ) : null}
        <p className="mt-8 text-[0.75rem] leading-relaxed text-ink-faint">
          Not sure which to pick? Each card shows your role. Roles are enforced on the server: a cashier cannot
          open the books, a manager cannot change your GSTIN, and only the owner can close periods or export data
          (unless explicitly granted).
        </p>
      </main>
    </div>
  );
}
