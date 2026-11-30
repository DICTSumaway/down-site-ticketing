import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getAttachments, getClosureRequests, getTicket, isUuid } from "@/lib/tickets/queries";
import { ISSUE_CATEGORY_LABELS } from "@/lib/tickets/rules";
import { ATTACHMENT_KIND_LABELS } from "@/lib/tickets/types";
import { formatDuration, formatManila, minutesBetween } from "@/lib/time";
import { PrintButton } from "./PrintButton";

export const instant = false;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <tr>
      <th className="w-56 border border-line bg-soft px-3 py-2 text-left align-top text-sm font-semibold">{label}</th>
      <td className="border border-line px-3 py-2 align-top text-sm whitespace-pre-wrap">{children}</td>
    </tr>
  );
}

/** Printable incident report for one closure request (SPEC 2A). */
export default async function IncidentReportPage({ params }: PageProps<"/tickets/[id]/closure/[requestId]/report">) {
  await requireUser();
  const { id, requestId } = await params;
  if (!isUuid(requestId)) notFound();
  const ticket = await getTicket(id);
  if (!ticket) notFound();
  const [closures, attachments] = await Promise.all([getClosureRequests(ticket.id), getAttachments(ticket.id)]);
  const req = closures.find((c) => c.id === requestId);
  if (!req) notFound();
  const files = attachments.filter((a) => a.closure_request_id === req.id);
  const photos = files.filter((f) => f.mime_type.startsWith("image/"));

  return (
    <div className="mx-auto max-w-4xl space-y-4 bg-white p-6 print:p-0">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <Link href={`/tickets/${ticket.id}`} className="link text-sm">
          ← Back to {ticket.ticket_no}
        </Link>
        <PrintButton />
      </div>

      <header className="border-b-4 border-navy pb-3">
        <div className="text-xs font-bold tracking-widest text-muted">
          DICT REGION III · FREE PUBLIC INTERNET ACCESS PROGRAM
        </div>
        <h1 className="m-0 mt-1 font-display text-2xl font-extrabold text-ink">Incident Report / Restoration Report</h1>
        <div className="mt-1 text-sm">
          Ticket <b className="font-mono">{ticket.ticket_no}</b> · Status of this request:{" "}
          <b>{req.status === "pending" ? "Pending DICT review" : req.status === "approved" ? "APPROVED" : "REJECTED"}</b>
        </div>
      </header>

      <table className="w-full border-collapse">
        <tbody>
          <Row label="Site">
            {ticket.site.site_name} ({ticket.site.site_code})
            {"\n"}
            {ticket.site.barangay ? `${ticket.site.barangay}, ` : ""}
            {ticket.site.municipality}, {ticket.site.province}
          </Row>
          <Row label="Provider / contract">
            {ticket.provider.name}
            {ticket.contract ? `\n${ticket.contract.name} (${ticket.contract.program})` : ""}
          </Row>
          <Row label="Issue reported">{ISSUE_CATEGORY_LABELS[ticket.issue_category]}</Row>
          <Row label="Down since">{formatManila(ticket.down_since)}</Row>
          <Row label="Restored at (as reported)">{formatManila(req.restored_at)}</Row>
          <Row label="Downtime (as reported)">
            {formatDuration(minutesBetween(ticket.down_since, req.restored_at))} (before any exclusions)
          </Row>
          <Row label="Problem found">{req.problem_found}</Row>
          <Row label="Cause of outage">{req.cause_of_outage}</Row>
          <Row label="Action taken">{req.action_taken}</Row>
          <Row label="Confirmed by beneficiary">
            {req.beneficiary_name}, {req.beneficiary_position}
            {"\n"}Contact: {req.beneficiary_contact_no}
            {"\n"}Confirmed: {formatManila(req.beneficiary_confirmed_at)}
          </Row>
          <Row label="Submitted by">
            {req.submitter?.full_name ?? "Provider"}, {formatManila(req.submitted_at)}
          </Row>
          <Row label="DICT review">
            {req.status === "pending"
              ? "Pending"
              : `${req.status === "approved" ? "Approved" : "Rejected"} by ${req.reviewer?.full_name ?? "DICT"}, ${formatManila(req.reviewed_at)}`}
            {req.rejection_reason ? `\nReason: ${req.rejection_reason}` : ""}
          </Row>
          <Row label="Attachments">
            {files.map((f) => `${ATTACHMENT_KIND_LABELS[f.kind]}: ${f.file_name}`).join("\n") || "—"}
          </Row>
        </tbody>
      </table>

      {photos.length > 0 && (
        <section className="break-inside-avoid">
          <h2 className="m-0 mb-2 font-display text-lg font-bold">Photos</h2>
          <div className="grid grid-cols-2 gap-3">
            {photos.map((p) => (
              <figure key={p.id} className="m-0 break-inside-avoid border border-line p-1.5">
                {p.url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.url} alt={p.file_name} className="block max-h-72 w-full object-contain" />
                )}
                <figcaption className="mt-1 text-xs text-muted">
                  {ATTACHMENT_KIND_LABELS[p.kind]} · {p.file_name}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <footer className="pt-4 text-xs text-muted">
        Generated by the DICT Region 3 - NOC Monitoring Ticketing System, {formatManila(new Date())} (Manila time).
      </footer>
    </div>
  );
}
