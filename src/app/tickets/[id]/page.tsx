import Link from "next/link";
import { notFound } from "next/navigation";
import { AttachmentList } from "@/components/AttachmentList";
import { Elapsed } from "@/components/Elapsed";
import { STATUS_ACCENT, StatusBadge } from "@/components/StatusBadge";
import { requireUser } from "@/lib/auth";
import { recipientList } from "@/lib/sla";
import { allowanceColor, computeDowntime, MONTHLY_ALLOWANCE_MINUTES } from "@/lib/tickets/downtime";
import {
  getAttachments,
  getClosureRequests,
  getExclusions,
  getTicket,
  getTicketEvents,
} from "@/lib/tickets/queries";
import {
  ISSUE_CATEGORY_LABELS,
  STATUS_LABELS,
  canComment,
  canRequestExclusion,
  canReview,
  canSubmitClosure,
  type TicketStatus,
} from "@/lib/tickets/rules";
import {
  EXCLUSION_TYPE_LABELS,
  type Attachment,
  type ClosureRequest,
  type Exclusion,
  type ReviewStatus,
  type TicketEvent,
} from "@/lib/tickets/types";
import { formatDuration, formatManila, minutesBetween, toManilaInputValue } from "@/lib/time";
import { reviewClosureAction, reviewExclusionAction } from "../actions";
import { CommentForm } from "./CommentForm";
import { ExclusionForm } from "./ExclusionForm";
import { ReviewForm } from "./ReviewForm";
import { TicketActions } from "./TicketActions";

// Always shows live database data, so this page waits for it instead of pre-rendering (Next.js 16).
export const instant = false;

const EVENT_TITLES: Record<string, string> = {
  created: "Ticket opened",
  edited: "Ticket edited",
  acknowledged: "Acknowledged",
  status_changed: "Status changed",
  comment: "Comment",
  attachment_added: "Attachment added",
  closure_requested: "Closure requested (incident report submitted)",
  closure_approved: "Closure approved — ticket closed",
  closure_rejected: "Closure rejected — clock keeps running",
  exclusion_requested: "Exclusion requested",
  exclusion_approved: "Exclusion approved",
  exclusion_rejected: "Exclusion rejected",
  escalated: "Escalated (SLA scheduler)",
  followup_sent: "Follow-up / reminder (SLA scheduler)",
  verification_overdue: "DICT verification overdue",
  cancelled: "Ticket cancelled",
  email: "Email",
};

const REVIEW_PILL: Record<ReviewStatus, string> = { pending: "p-violet", approved: "p-ok", rejected: "p-bad" };
const REVIEW_LABEL: Record<ReviewStatus, string> = { pending: "Pending DICT review", approved: "Approved", rejected: "Rejected" };
const ALLOWANCE_DOT = { green: "bg-ok", amber: "bg-[#f2b705]", red: "bg-bad" } as const;

/** Left stripe colour of each timeline entry. */
function eventColor(e: TicketEvent): string {
  if (e.event_type === "comment" || e.event_type === "email") return "#9aa9bb";
  if (e.event_type === "closure_rejected" || e.event_type === "exclusion_rejected") return "var(--color-warn)";
  if (e.event_type.startsWith("exclusion")) return "var(--color-violet)";
  if (e.to_status) return STATUS_ACCENT[e.to_status];
  return "var(--color-navy)";
}

function statusName(s: TicketStatus | null) {
  return s ? STATUS_LABELS[s] : "—";
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="field-label">{label}</dt>
      <dd className="m-0 mt-0.5 font-display font-semibold whitespace-pre-wrap">{children}</dd>
    </div>
  );
}

function Tile({ label, accent, children, sub }: { label: string; accent: string; children: React.ReactNode; sub?: string }) {
  return (
    <div className="tile" style={{ "--accent": accent } as React.CSSProperties}>
      <div className="tile-label">{label}</div>
      <div className="mt-1.5 font-display text-xl font-bold tabular-nums">{children}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

function EventItem({ e }: { e: TicketEvent }) {
  const actor = (e.metadata?.actor_label as string | undefined) ?? "System";
  const showMove = e.from_status !== e.to_status && e.event_type !== "comment";
  return (
    <li className="rounded-[9px] border border-line border-l-4 bg-white px-3.5 py-2.5" style={{ borderLeftColor: eventColor(e) }}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <b className="font-display text-[14.5px] font-semibold">{EVENT_TITLES[e.event_type] ?? e.event_type}</b>
        <span className="text-[12.5px] font-bold text-navy tabular-nums">{formatManila(e.created_at)}</span>
      </div>
      <div className="text-[12.5px] text-muted">
        {showMove && (
          <>
            {e.from_status ? `${statusName(e.from_status)} → ` : ""}
            {statusName(e.to_status)} ·{" "}
          </>
        )}
        {actor}
      </div>
      {e.remarks && <p className="mt-1.5 mb-0 rounded-md bg-soft px-2.5 py-1.5 text-sm whitespace-pre-wrap">{e.remarks}</p>}
      {Array.isArray(e.metadata?.to) && (
        <p className="mt-1 mb-0 text-xs text-muted">
          Email to: <b className="text-ink">{recipientList(e.metadata.to)}</b>
          {Array.isArray(e.metadata.cc) && (e.metadata.cc as unknown[]).length > 0 && (
            <>
              {" "}
              · CC: <b className="text-ink">{recipientList(e.metadata.cc)}</b>
            </>
          )}
          {typeof e.metadata.email === "string" && ` · ${e.metadata.email}`}
        </p>
      )}
    </li>
  );
}

function ClosureCard({
  req,
  files,
  ticketId,
  showReview,
}: {
  req: ClosureRequest;
  files: Attachment[];
  ticketId: string;
  showReview: boolean;
}) {
  return (
    <article
      className="space-y-4 rounded-[10px] border border-l-4 border-line bg-white p-4"
      style={{ borderLeftColor: req.status === "approved" ? "var(--color-ok)" : req.status === "rejected" ? "var(--color-bad)" : "var(--color-violet)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`pill ${REVIEW_PILL[req.status]}`}>{REVIEW_LABEL[req.status]}</span>
          <span className="text-sm text-muted">
            Submitted {formatManila(req.submitted_at)} by {req.submitter?.full_name ?? "provider"}
          </span>
        </div>
        <Link href={`/tickets/${ticketId}/closure/${req.id}/report`} className="link text-sm">
          Print incident report ↗
        </Link>
      </div>

      <dl className="m-0 grid gap-4 sm:grid-cols-2">
        <Detail label="Restored at">{formatManila(req.restored_at)}</Detail>
        <Detail label="Beneficiary confirmed">
          {req.beneficiary_name} ({req.beneficiary_position}) · {req.beneficiary_contact_no}
          {"\n"}
          <span className="font-sans text-sm font-normal text-muted">{formatManila(req.beneficiary_confirmed_at)}</span>
        </Detail>
        <Detail label="Problem found">{req.problem_found}</Detail>
        <Detail label="Cause of outage">{req.cause_of_outage}</Detail>
        <Detail label="Action taken">{req.action_taken}</Detail>
      </dl>

      <div>
        <div className="field-label mb-1.5">Files ({files.length})</div>
        <AttachmentList files={files} />
      </div>

      {req.status === "rejected" && req.rejection_reason && (
        <p className="alert-error m-0">
          Rejected by {req.reviewer?.full_name ?? "DICT"} on {formatManila(req.reviewed_at)}: {req.rejection_reason}
        </p>
      )}
      {req.status === "approved" && (
        <p className="m-0 text-sm font-semibold text-ok">
          Approved by {req.reviewer?.full_name ?? "DICT"} on {formatManila(req.reviewed_at)}.
        </p>
      )}
      {showReview && req.status === "pending" && (
        <ReviewForm
          action={reviewClosureAction}
          idField="request_id"
          id={req.id}
          ticketId={ticketId}
          approveLabel="Approve & close ticket"
          rejectLabel="Reject (site not restored)"
        />
      )}
    </article>
  );
}

function ExclusionRow({
  ex,
  files,
  ticketId,
  showReview,
}: {
  ex: Exclusion;
  files: Attachment[];
  ticketId: string;
  showReview: boolean;
}) {
  return (
    <article className="space-y-3 rounded-[10px] border border-line bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`pill ${REVIEW_PILL[ex.status]}`}>{REVIEW_LABEL[ex.status]}</span>
        <b className="font-display">{EXCLUSION_TYPE_LABELS[ex.exclusion_type]}</b>
        <span className="text-sm text-muted">
          {formatManila(ex.excluded_from)} → {formatManila(ex.excluded_to)} ·{" "}
          <b className="text-ink">{formatDuration(minutesBetween(ex.excluded_from, ex.excluded_to))}</b>
        </span>
      </div>
      <p className="m-0 text-sm whitespace-pre-wrap">{ex.remarks}</p>
      <AttachmentList files={files} />
      {ex.status === "rejected" && ex.rejection_reason && (
        <p className="alert-error m-0">Rejected by {ex.reviewer?.full_name ?? "DICT"}: {ex.rejection_reason}</p>
      )}
      {showReview && ex.status === "pending" && (
        <ReviewForm
          action={reviewExclusionAction}
          idField="exclusion_id"
          id={ex.id}
          ticketId={ticketId}
          approveLabel="Approve exclusion"
          rejectLabel="Reject exclusion"
        />
      )}
    </article>
  );
}

export default async function TicketDetailPage({ params, searchParams }: PageProps<"/tickets/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  // Row-Level Security returns nothing for another company's ticket, so providers get "not found".
  const ticket = await getTicket(id);
  if (!ticket) notFound();
  const [events, closures, exclusions, attachments] = await Promise.all([
    getTicketEvents(ticket.id),
    getClosureRequests(ticket.id),
    getExclusions(ticket.id),
    getAttachments(ticket.id),
  ]);

  const serverNow = new Date().toISOString();
  const site = ticket.site;
  const cancelled = ticket.status === "CANCELLED";

  // SPEC 3: clock from down_since to the approved restored_at; rejected closures are void.
  // Tickets closed in Phase 1-2 had no closure request: their clock stops at closed_at.
  const legacyStop = !ticket.restored_at && ticket.status === "CLOSED" ? ticket.closed_at : null;
  const dt = computeDowntime({
    downSince: ticket.down_since,
    closures: legacyStop ? [...closures, { restored_at: legacyStop, status: "approved" }] : closures,
    exclusions,
    now: serverNow,
  });
  const stoppedAt = ticket.restored_at ?? (dt.final ? dt.end : null);
  const dot = ALLOWANCE_DOT[allowanceColor(dt.netMinutes)];

  const filesFor = (pred: (a: Attachment) => boolean) => attachments.filter(pred);
  const reviewer = canReview(user.role);
  const pendingClosure = closures.find((c) => c.status === "pending");

  return (
    <div className="space-y-5">
      <Link href="/tickets" className="link text-sm">
        ← Back to tickets
      </Link>

      <div className="page-top">
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge">FPIAP · DICT REGION 3</span>
          <StatusBadge status={ticket.status} />
          <span className={`pill ${ticket.current_level >= 3 ? "p-bad" : ticket.current_level === 2 ? "p-warn" : "p-mut"}`}>
            Level L{ticket.current_level}
          </span>
          {ticket.sla_breached && <span className="pill p-bad">▲ SLA breached this month</span>}
        </div>
        <h1 className="font-mono">{ticket.ticket_no}</h1>
        <p>
          <b className="font-display text-ink">{site.site_name}</b> · <span className="font-mono">{site.site_code}</span> ·{" "}
          {site.barangay ? `${site.barangay}, ` : ""}
          {site.municipality}, {site.province}
        </p>
      </div>

      {sp.opened === "1" && !sp.warn && (
        <p className="m-0 rounded-lg border-l-4 border-ok bg-ok/10 px-4 py-2.5 text-sm">
          Ticket opened. The Incident Management Report PDF is saved below and goes with the email to the provider.
        </p>
      )}
      {typeof sp.warn === "string" && sp.warn && (
        <p role="alert" className="alert-error">
          {sp.warn}
        </p>
      )}

      {(() => {
        const reports = filesFor((a) => a.kind === "incident_report");
        const photos = filesFor((a) => a.kind === "outage_photo");
        return (
          <div className="card flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <b className="font-display">Incident Management Report</b>
            {reports.length === 0 ? (
              <span className="pill p-bad">No PDF yet</span>
            ) : (
              reports.map((a) => (
                <a key={a.id} href={a.url ?? undefined} target="_blank" rel="noreferrer" className="link">
                  📄 {a.closure_request_id ? "Provider report" : "Opening report"} · {formatManila(a.created_at)}
                </a>
              ))
            )}
            {photos.map((a, i) => (
              <a key={a.id} href={a.url ?? undefined} target="_blank" rel="noreferrer" className="link">
                Outage photo {i + 1}
              </a>
            ))}
          </div>
        );
      })()}

      {sp.submitted === "1" && ticket.status === "PENDING_VERIFICATION" && (
        <p className="m-0 rounded-lg border-l-4 border-ok bg-ok/10 px-4 py-2.5 text-sm">
          Closure request submitted. DICT will review it; you will see the result here.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-5">
        <Tile label="Down since" accent="var(--color-bad)">
          {formatManila(ticket.down_since)}
        </Tile>
        <Tile label="Restored at (approved)" accent="var(--color-ok)" sub={stoppedAt ? undefined : "Clock still running"}>
          {formatManila(stoppedAt)}
        </Tile>
        <Tile label="Downtime" accent={STATUS_ACCENT[ticket.status]} sub="Down since → restored (or now)">
          {cancelled ? "—" : <Elapsed from={ticket.down_since} until={stoppedAt} serverNow={serverNow} />}
        </Tile>
        <Tile label="Approved exclusions" accent="var(--color-violet)">
          {cancelled ? "—" : formatDuration(dt.excludedMinutes)}
        </Tile>
        <Tile label="Net downtime" accent="var(--color-navy)" sub={`vs ${MONTHLY_ALLOWANCE_MINUTES / 60} h monthly allowance`}>
          {cancelled ? (
            "—"
          ) : (
            <span className="inline-flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
              <Elapsed from={ticket.down_since} until={stoppedAt} serverNow={serverNow} minus={dt.excludedMinutes} />
            </span>
          )}
        </Tile>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="card">
          <h2 className="card-title">Site and contract</h2>
          <div className="card-sub">Provider and contract are taken from the site when the ticket is opened.</div>
          <dl className="m-0 grid grid-cols-2 gap-4">
            <Detail label="Provider">{ticket.provider.name}</Detail>
            <Detail label="Contract">{ticket.contract ? `${ticket.contract.name} (${ticket.contract.program})` : "—"}</Detail>
            <Detail label="Issue">{ISSUE_CATEGORY_LABELS[ticket.issue_category]}</Detail>
            <Detail label="Site type">{site.site_type ?? "—"}</Detail>
            {user.role !== "provider" && <Detail label="Assigned engineer">{ticket.assigned?.full_name ?? "—"}</Detail>}
            <Detail label="Opened">{formatManila(ticket.opened_at)}</Detail>
            <Detail label="Acknowledged">{formatManila(ticket.acknowledged_at)}</Detail>
            {ticket.closed_at && <Detail label="Closed (approved)">{formatManila(ticket.closed_at)}</Detail>}
            {ticket.cancelled_reason && <Detail label="Cancel reason">{ticket.cancelled_reason}</Detail>}
          </dl>
          {ticket.description && (
            <div className="mt-4">
              <div className="field-label">Description</div>
              <p className="mt-1 mb-0 text-sm whitespace-pre-wrap">{ticket.description}</p>
            </div>
          )}
        </section>

        <section className="card space-y-3">
          <div>
            <h2 className="card-title">Actions</h2>
            <div className="card-sub">Only the next allowed steps are shown.</div>
          </div>
          {canSubmitClosure(user.role, ticket.status) && (
            <div className="rounded-[10px] border border-l-4 border-line border-l-violet bg-soft p-3">
              <p className="m-0 mb-2 text-sm">
                Site back online? Submit the incident report with the beneficiary confirmation and at least 2 photos.
              </p>
              <Link href={`/tickets/${ticket.id}/closure`} className="btn btn-violet">
                Submit closure request
              </Link>
            </div>
          )}
          {ticket.status === "PENDING_VERIFICATION" && pendingClosure && (
            <p className="m-0 text-sm">
              {reviewer ? (
                <>
                  <b>Closure request waiting for your review</b>, see below.
                </>
              ) : (
                "Waiting for DICT verification."
              )}
            </p>
          )}
          <TicketActions key={ticket.status} ticketId={ticket.id} status={ticket.status} role={user.role} />
        </section>
      </div>

      {(closures.length > 0 || canSubmitClosure(user.role, ticket.status)) && (
        <section className="card space-y-3">
          <div>
            <h2 className="card-title">Closure requests ({closures.length})</h2>
            <div className="card-sub">
              Each request is the provider&apos;s incident report. Rejected requests are kept as evidence; a rejection
              means the clock never stopped.
            </div>
          </div>
          {closures.length === 0 && <p className="m-0 text-sm text-muted">None yet.</p>}
          {closures.map((c) => (
            <ClosureCard
              key={c.id}
              req={c}
              files={filesFor((a) => a.closure_request_id === c.id)}
              ticketId={ticket.id}
              showReview={reviewer}
            />
          ))}
        </section>
      )}

      {(exclusions.length > 0 || canRequestExclusion(user.role, ticket.status)) && (
        <section className="card space-y-3">
          <div>
            <h2 className="card-title">Exclusions ({exclusions.length})</h2>
            <div className="card-sub">
              Power interruption, preventive maintenance or force majeure. Only approved periods are subtracted from the
              downtime.
            </div>
          </div>
          {exclusions.map((x) => (
            <ExclusionRow
              key={x.id}
              ex={x}
              files={filesFor((a) => a.exclusion_id === x.id)}
              ticketId={ticket.id}
              showReview={reviewer}
            />
          ))}
          {canRequestExclusion(user.role, ticket.status) && (
            <ExclusionForm
              ticketId={ticket.id}
              downSinceInput={toManilaInputValue(ticket.down_since)}
              nowInput={toManilaInputValue(serverNow)}
            />
          )}
        </section>
      )}

      <section className="card">
        <h2 className="card-title">Timeline ({events.length})</h2>
        <div className="card-sub">Every action on this ticket, oldest first. Entries can never be edited or deleted.</div>
        <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
          {events.map((e) => (
            <EventItem key={e.id} e={e} />
          ))}
        </ol>
        {canComment(user.role) && (
          <div className="mt-4 border-t border-line pt-4">
            <CommentForm ticketId={ticket.id} />
          </div>
        )}
      </section>
    </div>
  );
}
