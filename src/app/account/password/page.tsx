import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { SetPasswordForm } from "./SetPasswordForm";

export const instant = false;

export default async function SetPasswordPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <div className="mx-auto max-w-md">
      <div className="page-top">
        <span className="badge">FPIAP · DICT Region 3</span>
        <h1>Set your password</h1>
        <p>
          Signed in as <b className="text-ink">{session.email}</b>. Choose a password of at least 10 characters.
        </p>
      </div>
      <SetPasswordForm />
    </div>
  );
}
