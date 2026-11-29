"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSupabase, DEV_ACTOR_LABEL } from "@/lib/supabase/server";
import { isUuid } from "@/lib/tickets/queries";
import { ISSUE_CATEGORIES, isStatus } from "@/lib/tickets/rules";
import { manilaInputToUtcIso } from "@/lib/time";

// Phase 1: no login yet, so there is no user check here.
// Phase 2 adds: "who is signed in, and is their role allowed to do this?" to every action.

export type ActionState = { error?: string; ok?: boolean };

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v.trim() : "";
}

export async function createTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const siteId = text(formData, "site_id");
  const category = text(formData, "issue_category");
  const description = text(formData, "description");
  const downSinceInput = text(formData, "down_since");

  if (!isUuid(siteId)) return { error: "Please pick a site." };
  if (!(ISSUE_CATEGORIES as readonly string[]).includes(category)) return { error: "Please pick an issue category." };
  if (description.length > 4000) return { error: "Description is too long (max 4000 characters)." };

  let downSince: string | null = null;
  if (downSinceInput) {
    downSince = manilaInputToUtcIso(downSinceInput);
    if (!downSince) return { error: '"Down since" is not a valid date and time.' };
  }

  const { data, error } = await getSupabase().rpc("create_ticket", {
    p_site_id: siteId,
    p_issue_category: category,
    p_description: description || null,
    p_down_since: downSince,
    p_actor_label: DEV_ACTOR_LABEL,
  });
  if (error) return { error: error.message };

  revalidatePath("/tickets");
  redirect(`/tickets/${(data as { id: string }).id}`);
}

export async function changeStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ticketId = text(formData, "ticket_id");
  const toStatus = text(formData, "to_status");
  const remarks = text(formData, "remarks");

  if (!isUuid(ticketId)) return { error: "Unknown ticket." };
  if (!isStatus(toStatus)) return { error: "Unknown status." };
  if (remarks.length > 2000) return { error: "Reason is too long (max 2000 characters)." };

  const { error } = await getSupabase().rpc("change_ticket_status", {
    p_ticket_id: ticketId,
    p_to_status: toStatus,
    p_remarks: remarks || null,
    p_actor_label: DEV_ACTOR_LABEL,
  });
  if (error) return { error: error.message };

  revalidatePath(`/tickets/${ticketId}`);
  revalidatePath("/tickets");
  return { ok: true };
}

export async function addCommentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ticketId = text(formData, "ticket_id");
  const comment = text(formData, "comment");

  if (!isUuid(ticketId)) return { error: "Unknown ticket." };
  if (!comment) return { error: "Comment cannot be empty." };
  if (comment.length > 4000) return { error: "Comment is too long (max 4000 characters)." };

  const { error } = await getSupabase().rpc("add_ticket_comment", {
    p_ticket_id: ticketId,
    p_comment: comment,
    p_actor_label: DEV_ACTOR_LABEL,
  });
  if (error) return { error: error.message };

  revalidatePath(`/tickets/${ticketId}`);
  return { ok: true };
}
