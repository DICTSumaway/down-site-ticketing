import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { signInWithGoogleAction } from "../auth-actions";
import { LoginForm } from "./LoginForm";

export const instant = false;

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const session = await getSession();
  if (session?.user) redirect("/dashboard");

  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/dashboard";
  const linkError = sp.error === "link";
  const googleError = sp.error === "google";
  const googleOn = process.env.NEXT_PUBLIC_GOOGLE_LOGIN === "on";

  return (
    <div className="mx-auto max-w-md">
      <div className="page-top">
        <span className="badge">FPIAP · DICT Region 3</span>
        <h1>Sign in</h1>
        <p>Accounts are created by the DICT admin. No account yet? Ask the Free Wi-Fi team.</p>
      </div>
      {linkError && (
        <p className="alert-error mb-4">That link is invalid or has expired. Ask the admin for a new one.</p>
      )}
      {session && !session.user && (
        <p className="alert-error mb-4">This account has no access. Ask the admin to activate it.</p>
      )}
      {googleError && (
        <p className="alert-error mb-4">
          Google sign-in failed. Use your @dict.gov.ph account, and ask the admin to add you under Users first.
        </p>
      )}
      {googleOn && (
        <form action={signInWithGoogleAction} className="card mb-4 space-y-2">
          <button className="btn btn-outline w-full justify-center">Sign in with Google (DICT account)</button>
          <p className="m-0 text-center text-xs text-muted">For @dict.gov.ph staff. Providers: use email and password below.</p>
        </form>
      )}
      <LoginForm next={next} />
    </div>
  );
}
