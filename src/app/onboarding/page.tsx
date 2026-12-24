import Link from "next/link";
import Image from "next/image";
import { requireUser } from "@/lib/server/auth";
import OnboardingForm from "@/components/auth/OnboardingForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up your business" };

export default async function OnboardingPage() {
  const user = await requireUser("/onboarding");
  return (
    <div className="paper-grain min-h-screen">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <Image src="/icon.svg" width={34} height={34} alt="" className="rounded-xl" />
          <span className="font-display text-lg font-semibold tracking-tight text-ink">Universal Billing</span>
        </Link>
        <Link href="/select-business" className="text-sm text-ink-soft hover:text-ink">
          Back to business switcher
        </Link>
      </header>
      <main className="mx-auto w-full max-w-6xl px-5 pb-20 sm:px-8">
        <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-faint">Onboarding</p>
        <h1 className="mt-1 font-display text-4xl leading-tight text-ink">Set up your business.</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">
          Everything below is saved in one database transaction. You get a working workspace with a chart of
          accounts, monthly periods and number series before your first sale — and you can see exactly what is
          missing for live invoicing.
        </p>
        <div className="card mt-8 p-6 sm:p-8">
          <OnboardingForm defaultEmail={user.email} defaultName={user.name} />
        </div>
      </main>
    </div>
  );
}
