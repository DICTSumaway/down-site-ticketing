import Link from "next/link";
import { notFound } from "next/navigation";
import { Elapsed } from "@/components/Elapsed";
import { StatusBadge } from "@/components/StatusBadge";
import { getTicket, getTicketEvents } from "@/lib/tickets/queries";
import { ISSUE_CATEGORY_LABELS, STATUS_LABELS, type TicketStatus } from "@/lib/tickets/rules";
import { SLA_DOT, slaColor, slaDueAt } from "@/lib/tickets/sla";
import type { TicketEvent } from "@/lib/tickets/types";
import { formatManila } from "@/lib/time";
import { CommentForm } from "./CommentForm";
import { TicketActions } from "./TicketActions";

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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

function statusName(s: TicketStatus | null) {
  return s ? STATUS_LABELS[s] : "—";
}

function EventItem({ e }: { e: TicketEvent }) {
  const actor = (e.metadata?.actor_label as string | undefined) ?? "System";
  const showMove = e.from_status !== e.to_status && e.event_type !== "comment";
  return (
    <li className="relative pl-6">
      <span className="absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full bg-slate-400" />
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-medium">{EVENT_TITLES[e.event_type] ?? e.event_type}</span>
        {showMove && (
          <span className="text-xs text-slate-500">
            {e.from_status ? `${statusName(e.from_status)} → ` : ""}
            {statusName(e.to_status)}
          </span>
        )}
      </div>
      <div className="text-xs text-slate-500">
        {formatManila(e.created_at)} · {actor}
      </div>
      {e.remarks && <p className="mt-1 whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm">{e.remarks}</p>}
    </li>
  );
}

export default async function TicketDetailPage({ params }: PageProps<"/tickets/[id]">) {
  const { id } = await params;
  const ticket = await getTicket(id);
  if (!ticket) notFound();
  const events = await getTicketEvents(ticket.id);

  const serverNow = new Date().toISOString();
  const slaHours = ticket.contract?.restoration_sla_hours;
  const dueAt = slaDueAt(ticket.down_since, slaHours);
  const color =
    ticket.status === "CANCELLED" ? "none" : slaColor(ticket.down_since, ticket.closed_at ?? serverNow, slaHours);

  return (
    <div className="space-y-6">
      <Link href="/tickets" className="text-sm text-blue-700 hover:underline">
        ← Back to tickets
      </Link>

      <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-xl font-semibold">{ticket.ticket_no}</h1>
          <StatusBadge status={ticket.status} />
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">Level L{ticket.current_level}</span>
        </div>
        <div>
          <div className="text-lg font-medium">{ticket.site.site_name}</div>
          <div className="text-sm text-slate-600">
            <span className="font-mono">{ticket.site.site_code}</span> · {ticket.site.barangay ? `${ticket.site.barangay}, ` : ""}
            {ticket.site.municipality}, {ticket.site.province}
            {ticket.site.site_type ? ` · ${ticket.site.site_type}` : ""}
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field label="Provider">{ticket.provider.name}</Field>
          <Field label="Contract">
            {ticket.contract ? `${ticket.contract.name} (${ticket.contract.program})` : "—"}
          </Field>
          <Field label="Issue">{ISSUE_CATEGORY_LABELS[ticket.issue_category]}</Field>
          <Field label="Down since">{formatManila(ticket.down_since)}</Field>
          <Field label={ticket.closed_at ? "Down since → closed" : "Elapsed"}>
            {ticket.status === "CANCELLED" ? (
              "—"
            ) : (
              <span className="inline-flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${SLA_DOT[color]}`} />
                <Elapsed from={ticket.down_since} until={ticket.closed_at} serverNow={serverNow} />
              </span>
            )}
          </Field>
          <Field label={`SLA due (${slaHours ?? "?"}h)`}>{formatManila(dueAt)}</Field>
          <Field label="Opened">{formatManila(ticket.opened_at)}</Field>
          <Field label="Acknowledged">{formatManila(ticket.acknowledged_at)}</Field>
          {ticket.closed_at && <Field label="Closed">{formatManila(ticket.closed_at)}</Field>}
          {ticket.cancelled_reason && <Field label="Cancel reason">{ticket.cancelled_reason}</Field>}
        </dl>

        {ticket.description && (
          <div>
            <div className="text-xs text-slate-500">Description</div>
            <p className="whitespace-pre-wrap text-sm">{ticket.description}</p>
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">Actions</h2>
        <TicketActions key={ticket.status} ticketId={ticket.id} status={ticket.status} />
        <p className="text-xs text-slate-500">
          Phase 1: everyone sees every button. Role-based buttons come with login in Phase 2; the closure form with
          restoration time and photos comes in Phase 3.
        </p>
      </section>

      <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">Timeline ({events.length})</h2>
        <ol className="space-y-4 border-l border-slate-200 pl-2">
          {events.map((e) => (
            <EventItem key={e.id} e={e} />
          ))}
        </ol>
        <CommentForm ticketId={ticket.id} />
      </section>
    </div>
  );
}
