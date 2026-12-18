import Link from "next/link";
import { CardDescription, CardTitle } from "@/components/ui/card";
import { fetchMeta } from "@/lib/api";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · BillSplit" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>;
}) {
  const [{ next, reset }, meta] = await Promise.all([searchParams, fetchMeta()]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <CardTitle className="text-4xl font-semibold tracking-[-0.03em]">Welcome back</CardTitle>
        <CardDescription>Sign in to see who owes whom.</CardDescription>
      </div>
      <LoginForm
        googleEnabled={meta.features.googleSignIn}
        next={next ?? "/dashboard"}
        justReset={reset === "1"}
      />
      <p className="text-center text-sm text-slate">
        New here?{" "}
        <Link href="/signup" className="font-medium text-cobalt hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
