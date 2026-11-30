-- Incident Management Report PDFs (DICT template) on ticket opening and on the provider's closure
-- request, outage photos on new tickets, and email attachments.

-- 1. New attachment kind for photos taken when the ticket is opened.
alter table public.attachments drop constraint attachments_kind_check;
alter table public.attachments add constraint attachments_kind_check check (kind in (
  'site_photo', 'beneficiary_confirmation', 'incident_report', 'exclusion_proof', 'other', 'outage_photo'));

-- 2. Email attachments. Emails for 'created' and 'closure_requested' wait (attachments_pending) until the
--    app has made the PDF; if that never happens they are sent without it after 15 minutes.
alter table public.email_log
  add column attachment_paths text[] not null default '{}',
  add column attachments_pending boolean not null default false;

create function private.mark_email_pending()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.event in ('created', 'closure_requested') then
    new.attachments_pending := true;
  end if;
  return new;
end;
$$;
create trigger email_log_mark_pending before insert on public.email_log
  for each row execute function private.mark_email_pending();

-- 3. Attach uploaded files to a ticket (and optionally its closure request).
--    DICT admin/engineer on any ticket; a provider only on its own company's tickets.
create function public.attach_ticket_files(p_ticket_id uuid, p_files jsonb, p_closure_request_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_t     public.tickets;
  v_n     integer;
begin
  select * into v_actor from private.require_actor();
  select * into v_t from public.tickets where id = p_ticket_id;
  if not found or v_actor.actor_role = 'viewer'
     or (v_actor.actor_role = 'provider' and v_t.provider_id is distinct from v_actor.actor_provider) then
    raise exception 'Ticket not found.';
  end if;
  if p_closure_request_id is not null and not exists (
    select 1 from public.closure_requests where id = p_closure_request_id and ticket_id = p_ticket_id) then
    raise exception 'Closure request not found.';
  end if;
  v_n := private.attach_files(p_ticket_id, p_files, v_actor.actor_id, p_closure_request_id, null,
                              array['outage_photo', 'incident_report', 'other']);
  return v_n;
end;
$$;

-- 4. The app hands over the PDF for the waiting email(s) of this ticket and event.
create function public.release_email_attachments(p_ticket_id uuid, p_event text, p_paths text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_t     public.tickets;
  v_n     integer;
begin
  select * into v_actor from private.require_actor();
  select * into v_t from public.tickets where id = p_ticket_id;
  if not found or v_actor.actor_role = 'viewer'
     or (v_actor.actor_role = 'provider' and v_t.provider_id is distinct from v_actor.actor_provider) then
    raise exception 'Ticket not found.';
  end if;
  if exists (select 1 from unnest(coalesce(p_paths, '{}')) p
             where private.ticket_id_from_path(p) is distinct from p_ticket_id) then
    raise exception 'Attachment is not stored under this ticket.';
  end if;
  update public.email_log
     set attachment_paths = coalesce(p_paths, '{}'), attachments_pending = false
   where ticket_id = p_ticket_id and event = p_event and attachments_pending;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke execute on function public.attach_ticket_files(uuid, jsonb, uuid), public.release_email_attachments(uuid, text, text[]) from public, anon;
grant execute on function public.attach_ticket_files(uuid, jsonb, uuid), public.release_email_attachments(uuid, text, text[]) to authenticated;
revoke execute on function private.mark_email_pending() from public, anon, authenticated;

-- 5. The sender skips waiting emails (for at most 15 minutes).
create or replace function public.claim_queued_emails(p_limit integer, p_modes text[])
returns setof public.email_log
language sql
security definer
set search_path = ''
as $$
  update public.email_log l
  set status = 'sending', attempts = l.attempts + 1
  where l.id in (
    select id from public.email_log
    where status = 'queued' and mode = any (p_modes)
      and (not attachments_pending or created_at < now() - interval '15 minutes')
    order by created_at
    limit greatest(1, least(p_limit, 50))
    for update skip locked
  )
  returning l.*;
$$;
