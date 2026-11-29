import { listActiveSites } from "@/lib/tickets/queries";
import { toManilaInputValue } from "@/lib/time";
import { NewTicketForm } from "./NewTicketForm";

export default async function NewTicketPage() {
  const sites = await listActiveSites();
  const nowInput = toManilaInputValue(new Date());

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">New ticket</h1>
      <NewTicketForm sites={sites} defaultDownSince={nowInput} />
    </div>
  );
}
