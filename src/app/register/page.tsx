import { redirect } from "next/navigation";
import AuthLayout from "@/components/auth/AuthLayout";
import RegisterForm from "@/components/auth/RegisterForm";
import { getSessionUser } from "@/lib/server/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create your account" };

export default async function RegisterPage() {
  const user = await getSessionUser();
  if (user) redirect("/select-business");
  return (
    <AuthLayout
      title="Start with one honest bill."
      subtitle="Create your login, then set up the business in a short onboarding wizard. The owner account you create is the only one that can approve credit, discounts above your threshold and period close."
    >
      <RegisterForm />
    </AuthLayout>
  );
}
