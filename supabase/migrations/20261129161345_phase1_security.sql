-- Phase 1: security.
-- Row-Level Security is ON for every table. There are no policies yet, so the public
-- (anon) and logged-in (authenticated) API roles can read or change NOTHING.
-- Until login arrives in Phase 2, only the Next.js server talks to the database,
-- using the secret key (service_role), which is never sent to the browser.
-- Phase 2 adds policies for each role, including provider isolation.

alter table public.providers       enable row level security;
alter table public.contracts       enable row level security;
alter table public.sites           enable row level security;
alter table public.ticket_counters enable row level security;
alter table public.tickets         enable row level security;
alter table public.ticket_events   enable row level security;

-- Table privileges: nothing for anon/authenticated yet.
revoke all on all tables in schema public from anon, authenticated;

grant select, insert, update, delete on public.providers, public.contracts, public.sites, public.tickets
  to service_role;
grant select, insert, update on public.ticket_counters to service_role;
-- The audit log can only be read and added to (the trigger also blocks update/delete).
grant select, insert on public.ticket_events to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Functions: Postgres lets everyone (PUBLIC) execute new functions by default. Remove that.
revoke execute on function
  public.next_ticket_no(),
  public.create_ticket(uuid, text, text, timestamptz, uuid, uuid, text),
  public.change_ticket_status(uuid, text, text, uuid, text),
  public.add_ticket_comment(uuid, text, uuid, text),
  public.prevent_ticket_event_changes()
  from public, anon, authenticated;

grant execute on function
  public.next_ticket_no(),
  public.create_ticket(uuid, text, text, timestamptz, uuid, uuid, text),
  public.change_ticket_status(uuid, text, text, uuid, text),
  public.add_ticket_comment(uuid, text, uuid, text)
  to service_role;
