import "server-only";
import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ISSUE_CATEGORY_LABELS, type IssueCategory } from "@/lib/tickets/rules";
import { formatManila } from "@/lib/time";
import { buildIncidentReportPdf, type IncidentReportInput, type ReportPhoto } from "./incident-pdf";

const BUCKET = "ticket-files";
const MAX_PHOTOS = 8;

type TicketRow = {
  id: string;
  ticket_no: string;
  issue_category: IssueCategory;
  description: string | null;
  down_since: string;
  site: { site_code: string; site_name: string; barangay: string | null; municipality: string; province: string };
  provider: { name: string };
  contract: { name: string; program: string } | null;
  opener: { full_name: string } | null;
  assigned: { full_name: string } | null;
};

async function loadTicket(supabase: SupabaseClient, ticketId: string): Promise<TicketRow> {
  const { data, error } = await supabase
    .from("tickets")
    .select(
      `id, ticket_no, issue_category, description, down_since,
       site:sites ( site_code, site_name, barangay, municipality, province ),
       provider:providers ( name ),
       contract:contracts ( name, program ),
       opener:profiles!tickets_opened_by_fkey ( full_name ),
       assigned:profiles!tickets_assigned_engineer_id_fkey ( full_name )`,
    )
    .eq("id", ticketId)
    .single();
  if (error) throw new Error(error.message);
  return data as unknown as TicketRow;
}

/** Downloads photo attachments (as the signed-in user) and shrinks them to a size fit for a PDF. */
async function loadPhotos(supabase: SupabaseClient, rows: { file_path: string; file_name: string; mime_type: string }[]): Promise<ReportPhoto[]> {
  const out: ReportPhoto[] = [];
  for (const r of rows.filter((x) => x.mime_type.startsWith("image/")).slice(0, MAX_PHOTOS)) {
    const { data } = await supabase.storage.from(BUCKET).download(r.file_path);
    if (!data) continue;
    try {
      const jpg = await sharp(Buffer.from(await data.arrayBuffer()))
        .rotate()
        .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
      out.push({ bytes: new Uint8Array(jpg), type: "jpg", caption: r.file_name });
    } catch {
      /* unreadable image: skipped */
    }
  }
  return out;
}

export async function loadLogo(): Promise<Uint8Array | null> {
  try {
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
    const res = await fetch(`${site}/logos/dict-r3.png`, { cache: "force-cache" });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

function location(t: TicketRow): string {
  const place = [t.site.barangay, t.site.municipality, t.site.province].filter(Boolean).join(", ");
  return `${t.site.site_code} · ${t.site.site_name}, ${place}`;
}

function project(t: TicketRow): string {
  return t.contract ? `${t.contract.name} (${t.contract.program})` : "-";
}

const today = () => formatManila(new Date()).replace(/,\s*\d{2}:\d{2}$/, "");

/** Saves the PDF under the ticket, attaches it (optionally to a closure request) and frees the waiting email. */
async function storeReport(
  supabase: SupabaseClient,
  ticketId: string,
  ticketNo: string,
  bytes: Uint8Array,
  suffix: string,
  emailEvent: "created" | "closure_requested",
  closureRequestId: string | null,
): Promise<string> {
  const fileName = `Incident-Report-${ticketNo}${suffix}.pdf`;
  const path = `tickets/${ticketId}/${crypto.randomUUID()}/${fileName}`;
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf" });
  if (upErr) throw new Error(`Saving the PDF failed: ${upErr.message}`);
  const { error: attErr } = await supabase.rpc("attach_ticket_files", {
    p_ticket_id: ticketId,
    p_closure_request_id: closureRequestId,
    p_files: [{ path, file_name: fileName, mime_type: "application/pdf", size_bytes: bytes.length, kind: "incident_report" }],
  });
  if (attErr) throw new Error(attErr.message);
  await supabase.rpc("release_email_attachments", { p_ticket_id: ticketId, p_event: emailEvent, p_paths: [path] });
  return path;
}

/** DICT version, when a ticket is opened (signed by the assigned engineer, else the person who opened it). */
export async function createOpeningReport(supabase: SupabaseClient, ticketId: string): Promise<string> {
  const t = await loadTicket(supabase, ticketId);
  const { data: att } = await supabase
    .from("attachments")
    .select("file_path, file_name, mime_type")
    .eq("ticket_id", ticketId)
    .eq("kind", "outage_photo")
    .order("created_at");
  const input: IncidentReportInput = {
    ticketNo: t.ticket_no,
    project: project(t),
    serviceProvider: t.provider.name,
    siteLocation: location(t),
    date: today(),
    rows: {
      dateTime: `${formatManila(t.down_since)} (Manila time); site still down`,
      nature: `${ISSUE_CATEGORY_LABELS[t.issue_category]}${t.description ? `: ${t.description}` : ""}`,
      action: `Ticket ${t.ticket_no} opened and endorsed to ${t.provider.name} for restoration.`,
      status: "Open - site down, awaiting restoration by the service provider.",
    },
    photos: await loadPhotos(supabase, att ?? []),
    // Signed by the assigned engineer; the person who opened the ticket if none is assigned.
    signatories: [{ label: "Prepared by:", name: t.assigned?.full_name ?? t.opener?.full_name ?? "", lines: ["Provincial Engineer", "DICT REGION - III"] }],
    logoPng: await loadLogo(),
  };
  return storeReport(supabase, ticketId, t.ticket_no, await buildIncidentReportPdf(input), "", "created", null);
}

/** Provider version, from a closure request (signed by the provider staff and the beneficiary). */
export async function createClosureReport(supabase: SupabaseClient, ticketId: string, requestId: string): Promise<string> {
  const t = await loadTicket(supabase, ticketId);
  const { data: req, error } = await supabase
    .from("closure_requests")
    .select(
      `restored_at, problem_found, cause_of_outage, action_taken, beneficiary_name, beneficiary_position,
       beneficiary_confirmed_at, submitter:profiles!closure_requests_submitted_by_fkey ( full_name )`,
    )
    .eq("id", requestId)
    .single();
  if (error) throw new Error(error.message);
  const r = req as unknown as {
    restored_at: string;
    problem_found: string;
    cause_of_outage: string;
    action_taken: string;
    beneficiary_name: string;
    beneficiary_position: string;
    beneficiary_confirmed_at: string;
    submitter: { full_name: string } | null;
  };
  const { data: att } = await supabase
    .from("attachments")
    .select("file_path, file_name, mime_type")
    .eq("closure_request_id", requestId)
    .eq("kind", "site_photo")
    .order("created_at");

  const input: IncidentReportInput = {
    ticketNo: t.ticket_no,
    project: project(t),
    serviceProvider: t.provider.name,
    siteLocation: location(t),
    date: today(),
    rows: {
      dateTime: `Down: ${formatManila(t.down_since)}\nRestored: ${formatManila(r.restored_at)} (Manila time)`,
      nature: `${r.problem_found}\nCause: ${r.cause_of_outage}`,
      action: r.action_taken,
      status: `Restored. Confirmed working by ${r.beneficiary_name} (${r.beneficiary_position}) on ${formatManila(r.beneficiary_confirmed_at)}. For DICT verification.`,
    },
    photos: await loadPhotos(supabase, att ?? []),
    signatories: [
      { label: "Prepared by:", name: r.submitter?.full_name ?? "", lines: ["Network Provider", t.provider.name] },
      { label: "Confirmed by:", name: r.beneficiary_name, lines: [r.beneficiary_position, "Beneficiary"] },
    ],
    logoPng: await loadLogo(),
  };
  return storeReport(supabase, ticketId, t.ticket_no, await buildIncidentReportPdf(input), "-provider", "closure_requested", requestId);
}
