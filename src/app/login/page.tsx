import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { LoginForm } from "./LoginForm";

export const instant = false;

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const session = await getSession();
  if (session?.user) redirect("/dashboard");

  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/dashboard";
  const linkError = sp.error === "link";

  return (
    <div className="mx-auto max-w-md">
      <div className="page-top">
        <span className="badge">FPIAP · DICT REGION 3</span>
        <h1>Sign in</h1>
        <p>Accounts are created by the DICT admin. No account yet? Ask the Free Wi-Fi team.</p>
      </div>
      {linkError && (
        <p className="alert-error mb-4">That link is invalid or has expired. Ask the admin for a new one.</p>
      )}
      {session && !session.user && (
        <p className="alert-error mb-4">This account has no access. Ask the admin to activate it.</p>
      )}
      <LoginForm next={next} />
    </div>
  );
}
