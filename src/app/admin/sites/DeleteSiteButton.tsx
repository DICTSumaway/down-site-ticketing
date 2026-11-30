"use client";

import { useActionState } from "react";
import { deleteSiteAction, type SaveState } from "../master-actions";

/** Delete one site (asks first). The server refuses if the site has tickets. */
export function DeleteSiteButton({ id, code }: { id: string; code: string }) {
  const [state, action, pending] = useActionState<SaveState, FormData>(deleteSiteAction, {});
  if (state.ok) return <span className="text-xs font-semibold text-ok">Deleted</span>;
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(`Delete site ${code} permanently? This cannot be undone.`)) e.preventDefault();
      }}
      className="inline"
    >
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className="text-sm font-medium text-bad underline underline-offset-2 hover:no-underline">
        {pending ? "Deleting…" : "Delete"}
      </button>
      {state.error && <span className="mt-1 block max-w-[220px] text-xs text-bad">{state.error}</span>}
    </form>
  );
}
