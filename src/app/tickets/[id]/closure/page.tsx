import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getTicket } from "@/lib/tickets/queries";
import { canSubmitClosure } from "@/lib/tickets/rules";
import { formatManila, toManilaInputValue } from "@/lib/time";
import { ClosureForm } from "./ClosureForm";

export const instant = false;

export default async function ClosureRequestPage({ params }: PageProps<"/tickets/[id]/closure">) {
  const user = await requireUser();
  const { id } = await params;
  const ticket = await getTicket(id);
  if (!ticket) notFound();
  if (!canSubmitClosure(user.role, ticket.status)) redirect(`/tickets/${ticket.id}`);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/tickets/${ticket.id}`} className="link text-sm">
        ← Back to {ticket.ticket_no}
      </Link>
      <div className="page-top">
        <span className="badge">INCIDENT REPORT · CLOSURE REQUEST</span>
        <h1>Request verification</h1>
        <p>
          <b className="font-display text-ink">{ticket.site.site_name}</b> · {ticket.site.site_code} · down since{" "}
          {formatManila(ticket.down_since)}. DICT will review this report and either close the ticket or send it back.
        </p>
      </div>
      <ClosureForm
        ticketId={ticket.id}
        downSinceInput={toManilaInputValue(ticket.down_since)}
        nowInput={toManilaInputValue(new Date())}
      />
    </div>
  );
}
