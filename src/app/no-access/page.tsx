import { signOutAction } from "../auth-actions";

export default function NoAccessPage() {
  return (
    <div className="mx-auto max-w-md">
      <div className="page-top">
        <span className="badge">FPIAP · DICT Region 3</span>
        <h1>No access</h1>
        <p>You are signed in, but this account has no active profile. Ask the DICT admin to set it up or reactivate it.</p>
      </div>
      <form action={signOutAction}>
        <button className="btn btn-outline">Sign out</button>
      </form>
    </div>
  );
}
