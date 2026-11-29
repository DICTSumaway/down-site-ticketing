import Link from "next/link";
import { notFound } from "next/navigation";
import { Elapsed } from "@/components/Elapsed";
import { STATUS_ACCENT, StatusBadge } from "@/components/StatusBadge";
import { getTicket, getTicketEvents } from "@/lib/tickets/queries";
import { requireUser } from "@/lib/auth";
import { ISSUE_CATEGORY_LABELS, STATUS_LABELS, canComment, type TicketStatus } from "@/lib/tickets/rules";
import { SLA_DOT, slaColor, slaDueAt } from "@/lib/tickets/sla";
import type { TicketEvent } from "@/lib/tickets/types";
import { formatManila } from "@/lib/time";
import { CommentForm } from "./CommentForm";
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
  closure_requested: "Closure requested (site reported restored)",
  closure_approved: "Closure approved — ticket closed",
  closure_rejected: "Closure rejected",
  escalated: "Escalated",
  followup_sent: "Follow-up sent",
  verification_overdue: "Verification overdue",
  cancelled: "Ticket cancelled",
};

/** Left stripe colour of each timeline entry. */
function eventColor(e: TicketEvent): string {
  if (e.event_type === "comment") return "#9aa9bb";
  if (e.event_type === "closure_rejected") return "var(--color-warn)";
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
      <dd className="m-0 mt-0.5 font-display font-semibold">{children}</dd>
    </div>
  );
}

function Tile({ label, accent, children }: { label: string; accent: string; children: React.ReactNode }) {
  return (
    <div className="tile" style={{ "--accent": accent } as React.CSSProperties}>
      <div className="tile-label">{label}</div>
      <div className="mt-1.5 font-display text-xl font-bold tabular-nums">{children}</div>
    </div>
  );
}

function EventItem({ e }: { e: TicketEvent }) {
  const actor = (e.metadata?.actor_label as string | undefined) ?? "System";
  const showMove = e.from_status !== e.to_status && e.event_type !== "comment";
  return (
    <li
      className="rounded-[9px] border border-line border-l-4 bg-white px-3.5 py-2.5"
      style={{ borderLeftColor: eventColor(e) }}
    >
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
    </li>
  );
}

export default async function TicketDetailPage({ params }: PageProps<"/tickets/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  // Row-Level Security returns nothing for another company's ticket, so providers get "not found".
  const ticket = await getTicket(id);
  if (!ticket) notFound();
  const events = await getTicketEvents(ticket.id);

  const serverNow = new Date().toISOString();
  const slaHours = ticket.contract?.restoration_sla_hours;
  const dueAt = slaDueAt(ticket.down_since, slaHours);
  const color =
    ticket.status === "CANCELLED" ? "none" : slaColor(ticket.down_since, ticket.closed_at ?? serverNow, slaHours);
  const site = ticket.site;

  return (
    <div className="space-y-5">
      <Link href="/tickets" className="link text-sm">
        ← Back to tickets
      </Link>

      <div className="page-top">
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge">FPIAP · DICT REGION 3</span>
          <StatusBadge status={ticket.status} />
          <span className="pill p-mut">Level L{ticket.current_level}</span>
        </div>
        <h1 className="font-mono">{ticket.ticket_no}</h1>
        <p>
          <b className="font-display text-ink">{site.site_name}</b> · <span className="font-mono">{site.site_code}</span> ·{" "}
          {site.barangay ? `${site.barangay}, ` : ""}
          {site.municipality}, {site.province}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-5">
        <Tile label={ticket.closed_at ? "Down → closed" : "Elapsed"} accent={STATUS_ACCENT[ticket.status]}>
          {ticket.status === "CANCELLED" ? (
            "—"
          ) : (
            <span className="inline-flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${SLA_DOT[color]}`} />
              <Elapsed from={ticket.down_since} until={ticket.closed_at} serverNow={serverNow} />
            </span>
          )}
        </Tile>
        <Tile label="Down since" accent="var(--color-bad)">
          {formatManila(ticket.down_since)}
        </Tile>
        <Tile label={`SLA due (test ${slaHours ?? "?"}h)`} accent="#f2b705">
          {formatManila(dueAt)}
        </Tile>
        <Tile label="Acknowledged" accent="var(--color-warn)">
          {formatManila(ticket.acknowledged_at)}
        </Tile>
        <Tile label={ticket.closed_at ? "Closed" : "Opened"} accent="var(--color-ok)">
          {formatManila(ticket.closed_at ?? ticket.opened_at)}
        </Tile>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="card">
          <h2 className="card-title">Site and contract</h2>
          <div className="card-sub">Provider and contract are taken from the site when the ticket is opened.</div>
          <dl className="m-0 grid grid-cols-2 gap-4">
            <Detail label="Provider">{ticket.provider.name}</Detail>
            <Detail label="Contract">
              {ticket.contract ? `${ticket.contract.name} (${ticket.contract.program})` : "—"}
            </Detail>
            <Detail label="Issue">{ISSUE_CATEGORY_LABELS[ticket.issue_category]}</Detail>
            <Detail label="Site type">{site.site_type ?? "—"}</Detail>
            {user.role !== "provider" && (
              <Detail label="Assigned engineer">{ticket.assigned?.full_name ?? "—"}</Detail>
            )}
            <Detail label="Opened">{formatManila(ticket.opened_at)}</Detail>
            {ticket.cancelled_reason && <Detail label="Cancel reason">{ticket.cancelled_reason}</Detail>}
          </dl>
          {ticket.description && (
            <div className="mt-4">
              <div className="field-label">Description</div>
              <p className="mt-1 mb-0 text-sm whitespace-pre-wrap">{ticket.description}</p>
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Actions</h2>
          <div className="card-sub">Only the next allowed steps are shown.</div>
          <TicketActions key={ticket.status} ticketId={ticket.id} status={ticket.status} role={user.role} />
          <p className="mt-4 mb-0 text-xs text-muted">
            The closure form with restoration time and photos comes in Phase 3.
          </p>
        </section>
      </div>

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
