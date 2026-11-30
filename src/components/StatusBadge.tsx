import { STATUS_LABELS, type TicketStatus } from "@/lib/tickets/rules";

export const STATUS_PILL: Record<TicketStatus, string> = {
  OPEN: "p-bad",
  ACKNOWLEDGED: "p-warn",
  IN_PROGRESS: "p-info",
  PENDING_VERIFICATION: "p-violet",
  CLOSED: "p-ok",
  CANCELLED: "p-mut",
};

/** Colour used for the top stripe of status tiles. */
export const STATUS_ACCENT: Record<TicketStatus, string> = {
  OPEN: "var(--color-bad)",
  ACKNOWLEDGED: "var(--color-warn)",
  IN_PROGRESS: "var(--color-info)",
  PENDING_VERIFICATION: "var(--color-violet)",
  CLOSED: "var(--color-ok)",
  CANCELLED: "#9aa9bb",
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span className={`pill ${STATUS_PILL[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}
