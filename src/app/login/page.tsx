import { redirect } from "next/navigation";
import AuthLayout from "@/components/auth/AuthLayout";
import LoginForm from "@/components/auth/LoginForm";
import { getSessionUser } from "@/lib/server/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (user) redirect("/select-business");
  const params = await searchParams;
  const nextParam = typeof params.next === "string" && params.next.startsWith("/") ? params.next : undefined;
  const showDemo = process.env.UB_DEMO_MODE !== "0";
  return (
    <AuthLayout
      title="Welcome back."
      subtitle="Sign in to your billing workspace. Sessions are server-side and expire automatically; every action is re-authorised on the server."
      aside={
        <div className="space-y-4">
          <div className="rounded-[1.05rem] border border-transparent bg-[var(--primary)] p-6 text-white shadow-[var(--shadow-card)]">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-white/50">Why totals can be trusted</p>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-white/80">
              <li className="flex gap-2.5"><span className="text-[var(--color-lime)]">01</span> Prices and GST are calculated on the server, never in the browser.</li>
              <li className="flex gap-2.5"><span className="text-[var(--color-lime)]">02</span> Every sale posts a balanced journal and a stock movement in one transaction.</li>
              <li className="flex gap-2.5"><span className="text-[var(--color-lime)]">03</span> Retried submissions with the same key return the same invoice — never a duplicate.</li>
              <li className="flex gap-2.5"><span className="text-[var(--color-lime)]">04</span> Issued invoices are immutable; corrections happen through credit notes.</li>
            </ul>
          </div>
          <div className="card p-5 text-[0.8rem] leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">Demo workspace</p>
            <p className="mt-1">
              Two fictional businesses: <span className="font-medium">Aran Retail &amp; Provisions</span> (Chennai)
              and <span className="font-medium">Kovai Tiffin Kitchen</span> (Coimbatore). Demo accounts are listed
              on the form and use the shared password <code className="mono">Demo@2025</code>. No real GSTINs,
              customers or payments are involved.
            </p>
          </div>
        </div>
      }
    >
      <LoginForm next={nextParam} showDemo={showDemo} />
    </AuthLayout>
  );
}
