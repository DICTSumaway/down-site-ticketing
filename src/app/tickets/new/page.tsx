import { listActiveSites } from "@/lib/tickets/queries";
import { toManilaInputValue } from "@/lib/time";
import { NewTicketForm } from "./NewTicketForm";

// Always shows live database data, so this page waits for it instead of pre-rendering (Next.js 16).
export const instant = false;

export default async function NewTicketPage() {
  const sites = await listActiveSites();
  const nowInput = toManilaInputValue(new Date());

  return (
    <div className="mx-auto max-w-3xl">
      <div className="page-top">
        <span className="badge">FPIAP · DICT REGION 3</span>
        <h1>New ticket</h1>
        <p>Report a Free Wi-Fi site that is down. Provider and contract come from the site.</p>
      </div>
      <NewTicketForm sites={sites} defaultDownSince={nowInput} />
    </div>
  );
}
