"use client";

import { useActionState } from "react";
import { addCommentAction, type ActionState } from "../actions";

export function CommentForm({ ticketId }: { ticketId: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(addCommentAction, {});

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="ticket_id" value={ticketId} />
      <textarea
        name="comment"
        rows={2}
        required
        maxLength={4000}
        placeholder="Add a comment or update…"
        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
      />
      {state.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-50"
      >
        {pending ? "Posting…" : "Post comment"}
      </button>
    </form>
  );
}
