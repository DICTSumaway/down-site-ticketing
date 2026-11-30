import { requireRole } from "@/lib/auth";
import { listActiveSites, listEngineers } from "@/lib/tickets/queries";
import { toManilaInputValue } from "@/lib/time";
import { NewTicketForm } from "./NewTicketForm";

// Always shows live database data, so this page waits for it instead of pre-rendering (Next.js 16).
export const instant = false;

export default async function NewTicketPage() {
  const user = await requireRole(["dict_admin", "dict_engineer"]);
  const [sites, engineers] = await Promise.all([listActiveSites(), listEngineers()]);
  const nowInput = toManilaInputValue(new Date());

  return (
    <div className="mx-auto max-w-4xl">
      <div className="page-top">
        <span className="badge">FPIAP · DICT REGION 3</span>
        <h1>New ticket</h1>
        <p>Report a Free Wi-Fi site that is down. Provider and contract come from the site.</p>
      </div>
      <NewTicketForm
        sites={sites}
        engineers={engineers}
        defaultEngineerId={user.id}
        defaultDownSince={nowInput}
        preparedBy={user.fullName}
      />
    </div>
  );
}
