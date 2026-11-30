"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getSession } from "@/lib/auth";
import { kickDispatch } from "@/lib/email/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { isUuid } from "@/lib/tickets/queries";
import { ISSUE_CATEGORIES, canComment, canOpenTickets, canReview, isStatus } from "@/lib/tickets/rules";
import { missingForClosure, type UploadedFile } from "@/lib/tickets/uploads";
import { createClosureReport, createOpeningReport } from "@/lib/reports/incident-report-server";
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

/** After the response: send any emails this action queued (only if both email switches allow it). */
function sendQueuedEmailsLater() {
  after(async () => {
    await kickDispatch();
  });
}

/** Step 1 of opening a ticket. The email waits for step 2 (finishTicketAction) to add the PDF. */
export async function openTicketAction(formData: FormData): Promise<ActionState & { id?: string }> {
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
  return { ok: true, id: (data as { id: string }).id };
}

/**
 * Step 2: attach the photos the browser uploaded, make the Incident Management Report PDF
 * (DICT template), attach it to the ticket and to the waiting "ticket opened" email, then send.
 * If the PDF fails the ticket stays open and the email goes out without it after 15 minutes.
 */
export async function finishTicketAction(ticketId: string, photos: UploadedFile[]): Promise<ActionState> {
  const user = await signedInUser();
  if (!user || !canOpenTickets(user.role)) return { error: "Please sign in again." };
  if (!isUuid(ticketId)) return { error: "Unknown ticket." };
  const supabase = await createSupabaseServer();
  let warning: string | undefined;
  try {
    const files = (photos ?? []).filter((p) => p.kind === "outage_photo").slice(0, 8);
    if (files.length) {
      const { error } = await supabase.rpc("attach_ticket_files", { p_ticket_id: ticketId, p_files: files });
      if (error) throw new Error(error.message);
    }
    await createOpeningReport(supabase, ticketId);
  } catch (e) {
    warning = `The ticket is open, but the incident report PDF could not be made: ${(e as Error).message}`;
  }
  sendQueuedEmailsLater();
  revalidatePath(`/tickets/${ticketId}`);
  revalidatePath("/dashboard");
  return warning ? { error: warning } : { ok: true };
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

// ---------------------------------------------------------------------------
// Phase 3: closure requests (incident report) and exclusions.
// Files are uploaded by the browser straight to Storage first; these actions then send the
// answers plus the list of uploaded files to the database, which checks everything again.
// ---------------------------------------------------------------------------

export type ClosurePayload = {
  ticketId: string;
  restoredAt: string; // datetime-local, Manila
  problemFound: string;
  causeOfOutage: string;
  actionTaken: string;
  beneficiaryName: string;
  beneficiaryPosition: string;
  beneficiaryContactNo: string;
  beneficiaryConfirmedAt: string; // datetime-local, Manila
  files: UploadedFile[];
};

export async function submitClosureAction(p: ClosurePayload): Promise<ActionState> {
  const user = await signedInUser();
  if (!user) return { error: "Please sign in again." };
  if (user.role !== "provider") return { error: "Only the provider submits closure requests." };
  if (!isUuid(p.ticketId)) return { error: "Unknown ticket." };

  const restoredAt = manilaInputToUtcIso(p.restoredAt);
  const confirmedAt = manilaInputToUtcIso(p.beneficiaryConfirmedAt);
  const missing = missingForClosure(
    {
      restored_at: restoredAt ?? "",
      problem_found: p.problemFound,
      cause_of_outage: p.causeOfOutage,
      action_taken: p.actionTaken,
      beneficiary_name: p.beneficiaryName,
      beneficiary_position: p.beneficiaryPosition,
      beneficiary_contact_no: p.beneficiaryContactNo,
      beneficiary_confirmed_at: confirmedAt ?? "",
    },
    p.files ?? [],
  );
  if (missing.length) return { error: `Still missing: ${missing.join(", ")}.` };
  const tooLong = [p.problemFound, p.causeOfOutage, p.actionTaken].some((t) => t.length > 4000);
  if (tooLong) return { error: "Answers are limited to 4000 characters each." };

  const supabase = await createSupabaseServer();
  const { data: req, error } = await supabase.rpc("submit_closure_request", {
    p_ticket_id: p.ticketId,
    p_restored_at: restoredAt,
    p_problem_found: p.problemFound,
    p_cause_of_outage: p.causeOfOutage,
    p_action_taken: p.actionTaken,
    p_beneficiary_name: p.beneficiaryName,
    p_beneficiary_position: p.beneficiaryPosition,
    p_beneficiary_contact_no: p.beneficiaryContactNo,
    p_beneficiary_confirmed_at: confirmedAt,
    p_files: p.files,
  });
  if (error) return { error: error.message };
  try {
    await createClosureReport(supabase, p.ticketId, (req as { id: string }).id);
  } catch (e) {
    console.error("[report] closure PDF failed:", e); // email still goes out after 15 minutes
  }
  sendQueuedEmailsLater();

  revalidatePath(`/tickets/${p.ticketId}`);
  revalidatePath("/tickets");
  return { ok: true };
}

export async function reviewClosureAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await signedInUser();
  if (!user) return { error: "Please sign in again." };
  if (!canReview(user.role)) return { error: "Only DICT engineers review closure requests." };

  const requestId = text(formData, "request_id");
  const ticketId = text(formData, "ticket_id");
  const decision = text(formData, "decision");
  const reason = text(formData, "reason");
  if (!isUuid(requestId) || !isUuid(ticketId)) return { error: "Unknown closure request." };
  if (decision !== "approve" && decision !== "reject") return { error: "Choose approve or reject." };
  if (decision === "reject" && !reason) return { error: "A reason is required to reject." };

  const supabase = await createSupabaseServer();
  if (decision === "approve") {
    // Rule: no Incident Management Report PDF on this closure request → the ticket stays open.
    const hasPdf = async () => {
      const { count } = await supabase
        .from("attachments")
        .select("id", { count: "exact", head: true })
        .eq("closure_request_id", requestId)
        .eq("kind", "incident_report");
      return (count ?? 0) > 0;
    };
    if (!(await hasPdf())) {
      try {
        await createClosureReport(supabase, ticketId, requestId);
      } catch {
        // checked again below
      }
      if (!(await hasPdf()))
        return { error: "No Incident Management Report PDF for this closure request, so the ticket stays open. Try again, or ask the provider to resubmit." };
    }
  }
  const { error } = await supabase.rpc("review_closure_request", {
    p_request_id: requestId,
    p_approve: decision === "approve",
    p_reason: reason || null,
  });
  if (error) return { error: error.message };
  sendQueuedEmailsLater();

  revalidatePath(`/tickets/${ticketId}`);
  revalidatePath("/tickets");
  return { ok: true };
}

export type ExclusionPayload = {
  ticketId: string;
  exclusionType: string;
  excludedFrom: string; // datetime-local, Manila
  excludedTo: string;
  remarks: string;
  files: UploadedFile[];
};

export async function requestExclusionAction(p: ExclusionPayload): Promise<ActionState> {
  const user = await signedInUser();
  if (!user) return { error: "Please sign in again." };
  if (user.role !== "provider") return { error: "Only the provider requests exclusions." };
  if (!isUuid(p.ticketId)) return { error: "Unknown ticket." };

  const from = manilaInputToUtcIso(p.excludedFrom);
  const to = manilaInputToUtcIso(p.excludedTo);
  if (!from || !to) return { error: "Enter the start and end of the excluded period." };
  if (!p.remarks.trim()) return { error: "Remarks are required." };
  if (!(p.files ?? []).some((f) => f.kind === "exclusion_proof")) return { error: "Attach at least one proof file." };

  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("request_exclusion", {
    p_ticket_id: p.ticketId,
    p_exclusion_type: p.exclusionType,
    p_excluded_from: from,
    p_excluded_to: to,
    p_remarks: p.remarks,
    p_files: p.files,
  });
  if (error) return { error: error.message };

  revalidatePath(`/tickets/${p.ticketId}`);
  return { ok: true };
}

export async function reviewExclusionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await signedInUser();
  if (!user) return { error: "Please sign in again." };
  if (!canReview(user.role)) return { error: "Only DICT engineers review exclusions." };

  const exclusionId = text(formData, "exclusion_id");
  const ticketId = text(formData, "ticket_id");
  const decision = text(formData, "decision");
  const reason = text(formData, "reason");
  if (!isUuid(exclusionId) || !isUuid(ticketId)) return { error: "Unknown exclusion." };
  if (decision !== "approve" && decision !== "reject") return { error: "Choose approve or reject." };
  if (decision === "reject" && !reason) return { error: "A reason is required to reject." };

  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("review_exclusion", {
    p_exclusion_id: exclusionId,
    p_approve: decision === "approve",
    p_reason: reason || null,
  });
  if (error) return { error: error.message };

  revalidatePath(`/tickets/${ticketId}`);
  revalidatePath("/tickets");
  return { ok: true };
}
