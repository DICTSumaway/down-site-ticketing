"use client";

import { useActionState } from "react";
import { addCommentAction, type ActionState } from "../actions";

export function CommentForm({ ticketId }: { ticketId: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(addCommentAction, {});

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="ticket_id" value={ticketId} />
      <label className="flex flex-col gap-1">
        <span className="field-label">Add a comment</span>
        <textarea
          name="comment"
          rows={2}
          required
          maxLength={4000}
          placeholder="Update, finding, or note for the team…"
          className="input"
        />
      </label>
      {state.error && (
        <p role="alert" className="alert-error">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-outline">
        {pending ? "Posting…" : "Post comment"}
      </button>
    </form>
  );
}
