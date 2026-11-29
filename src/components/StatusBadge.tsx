import { STATUS_LABELS, type TicketStatus } from "@/lib/tickets/rules";

const COLORS: Record<TicketStatus, string> = {
  OPEN: "bg-red-100 text-red-800 ring-red-200",
  ACKNOWLEDGED: "bg-orange-100 text-orange-800 ring-orange-200",
  IN_PROGRESS: "bg-blue-100 text-blue-800 ring-blue-200",
  PENDING_VERIFICATION: "bg-violet-100 text-violet-800 ring-violet-200",
  CLOSED: "bg-green-100 text-green-800 ring-green-200",
  CANCELLED: "bg-slate-100 text-slate-600 ring-slate-200",
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${COLORS[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
