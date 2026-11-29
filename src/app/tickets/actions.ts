"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { isUuid } from "@/lib/tickets/queries";
import { ISSUE_CATEGORIES, canComment, canOpenTickets, isStatus } from "@/lib/tickets/rules";
import { manilaInputToUtcIso } from "@/lib/time";

// Server actions can be called directly (not only from our buttons), so each one checks who is
// signed in. The database functions then check the role again and record the real person.

export type ActionState = { error?: string; ok?: boolean };

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v.trim() : "";
}

async function signedInUser() {
  const session = await getSession();
  return session?.user ?? null;
}

export async function createTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await signedInUser();
  if (!user) return { error: "Please sign in again." };
  if (!canOpenTickets(user.role)) return { error: "Only DICT engineers can open tickets." };

  const siteId = text(formData, "site_id");
  const category = text(formData, "issue_category");
  const description = text(formData, "description");
  const downSinceInput = text(formData, "down_since");
  const engineerId = text(formData, "assigned_engineer_id");

  if (!isUuid(siteId)) return { error: "Please pick a site." };
  if (!(ISSUE_CATEGORIES as readonly string[]).includes(category)) return { error: "Please pick an issue category." };
  if (description.length > 4000) return { error: "Description is too long (max 4000 characters)." };
  if (engineerId && !isUuid(engineerId)) return { error: "Unknown engineer." };

  let downSince: string | null = null;
  if (downSinceInput) {
    downSince = manilaInputToUtcIso(downSinceInput);
    if (!downSince) return { error: '"Down since" is not a valid date and time.' };
  }

  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("create_ticket", {
    p_site_id: siteId,
    p_issue_category: category,
    p_description: description || null,
    p_down_since: downSince,
    p_assigned_engineer_id: engineerId || null,
  });
  if (error) return { error: error.message };

  revalidatePath("/tickets");
  redirect(`/tickets/${(data as { id: string }).id}`);
}

export async function changeStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await signedInUser();
  if (!user) return { error: "Please sign in again." };

  const ticketId = text(formData, "ticket_id");
  const toStatus = text(formData, "to_status");
  const remarks = text(formData, "remarks");

  if (!isUuid(ticketId)) return { error: "Unknown ticket." };
  if (!isStatus(toStatus)) return { error: "Unknown status." };
  if (remarks.length > 2000) return { error: "Reason is too long (max 2000 characters)." };

  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("change_ticket_status", {
    p_ticket_id: ticketId,
    p_to_status: toStatus,
    p_remarks: remarks || null,
  });
  if (error) return { error: error.message };

  revalidatePath(`/tickets/${ticketId}`);
  revalidatePath("/tickets");
  return { ok: true };
}

export async function addCommentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await signedInUser();
  if (!user) return { error: "Please sign in again." };
  if (!canComment(user.role)) return { error: "Your role is read-only." };

  const ticketId = text(formData, "ticket_id");
  const comment = text(formData, "comment");

  if (!isUuid(ticketId)) return { error: "Unknown ticket." };
  if (!comment) return { error: "Comment cannot be empty." };
  if (comment.length > 4000) return { error: "Comment is too long (max 4000 characters)." };

  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("add_ticket_comment", {
    p_ticket_id: ticketId,
    p_comment: comment,
  });
  if (error) return { error: error.message };

  revalidatePath(`/tickets/${ticketId}`);
  revalidatePath("/tickets");
  return { ok: true };
}
