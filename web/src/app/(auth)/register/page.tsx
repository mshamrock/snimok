import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { getCurrentUser } from "@/lib/auth";
import { safeNext } from "@/lib/redirect";
import { register } from "../actions";

export const metadata = { title: "Sign up", robots: { index: false, follow: true } };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { next } = await searchParams;
  // Only on-site paths survive; anything else is dropped before it reaches the form.
  const nextPath = typeof next === "string" ? safeNext(next, "") || undefined : undefined;
  if (await getCurrentUser()) redirect(nextPath ?? "/captures");
  return <AuthForm mode="register" action={register} next={nextPath} />;
}
