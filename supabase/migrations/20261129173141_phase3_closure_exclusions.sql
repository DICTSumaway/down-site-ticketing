-- Phase 3: closure requests (= incident report, SPEC 2A), file attachments in Supabase Storage,
-- downtime exclusions (SPEC 3A), downtime stored on approval (SPEC 3), and removal of the
-- per-ticket SLA hours (the SLA is now the monthly per-site table, SPEC 3A).

-- ---------------------------------------------------------------------------
-- 1. Remove per-ticket SLA hours
-- ---------------------------------------------------------------------------
alter table public.contracts drop column restoration_sla_hours;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table public.closure_requests (
  id                        uuid primary key default gen_random_uuid(),
  ticket_id                 uuid not null references public.tickets (id),
  submitted_by              uuid not null references public.profiles (id),
  submitted_at              timestamptz not null default now(),
  restored_at               timestamptz not null,
  problem_found             text not null check (btrim(problem_found) <> ''),
  cause_of_outage           text not null check (btrim(cause_of_outage) <> ''),
  action_taken              text not null check (btrim(action_taken) <> ''),
  beneficiary_name          text not null check (btrim(beneficiary_name) <> ''),
  beneficiary_position      text not null check (btrim(beneficiary_position) <> ''),
  beneficiary_contact_no    text not null check (btrim(beneficiary_contact_no) <> ''),
  beneficiary_confirmed_at  timestamptz not null,
  status                    text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by               uuid references public.profiles (id),
  reviewed_at               timestamptz,
  rejection_reason          text,
  check (status <> 'rejected' or btrim(coalesce(rejection_reason, '')) <> '')
);
create index closure_requests_ticket_id_idx on public.closure_requests (ticket_id, submitted_at);
-- At most one pending request per ticket.
create unique index closure_requests_one_pending_idx on public.closure_requests (ticket_id) where status = 'pending';

create table public.downtime_exclusions (
  id                uuid primary key default gen_random_uuid(),
  ticket_id         uuid not null references public.tickets (id),
  exclusion_type    text not null check (exclusion_type in ('power_interruption', 'preventive_maintenance', 'force_majeure')),
  excluded_from     timestamptz not null,
  excluded_to       timestamptz not null,
  remarks           text not null check (btrim(remarks) <> ''),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_by      uuid not null references public.profiles (id),
  submitted_at      timestamptz not null default now(),
  reviewed_by       uuid references public.profiles (id),
  reviewed_at       timestamptz,
  rejection_reason  text,
  check (excluded_to > excluded_from),
  check (status <> 'rejected' or btrim(coalesce(rejection_reason, '')) <> '')
);
create index downtime_exclusions_ticket_id_idx on public.downtime_exclusions (ticket_id);

create table public.attachments (
  id                  uuid primary key default gen_random_uuid(),
  ticket_id           uuid not null references public.tickets (id),
  closure_request_id  uuid references public.closure_requests (id),
  exclusion_id        uuid references public.downtime_exclusions (id),
  kind                text not null check (kind in ('site_photo', 'beneficiary_confirmation', 'incident_report', 'exclusion_proof', 'other')),
  uploaded_by         uuid not null references public.profiles (id),
  file_path           text not null unique,
  file_name           text not null,
  mime_type           text not null,
  size_bytes          bigint,
  created_at          timestamptz not null default now()
);
create index attachments_ticket_id_idx on public.attachments (ticket_id);
create index attachments_closure_request_id_idx on public.attachments (closure_request_id);
create index attachments_exclusion_id_idx on public.attachments (exclusion_id);

-- Evidence is permanent: these rows can be read and added, never edited or deleted directly.
alter table public.closure_requests    enable row level security;
alter table public.downtime_exclusions enable row level security;
alter table public.attachments         enable row level security;
revoke all on public.closure_requests, public.downtime_exclusions, public.attachments from anon, authenticated;
grant select on public.closure_requests, public.downtime_exclusions, public.attachments to authenticated;

-- Same visibility rule as tickets: DICT sees all, a provider sees its own company's.
create function private.can_view_ticket(p_ticket_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select private.is_dict())
    or exists (
      select 1 from public.tickets t
      where t.id = p_ticket_id and t.provider_id = (select private.app_provider_id())
    ),
    false);
$$;

-- Who may upload files for a ticket: the ticket's own provider, or DICT admin/engineer.
create function private.can_upload_for_ticket(p_ticket_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select private.app_role()) in ('dict_admin', 'dict_engineer')
    or exists (
      select 1 from public.tickets t
      where t.id = p_ticket_id and t.provider_id = (select private.app_provider_id())
    ),
    false);
$$;

revoke execute on function private.can_view_ticket(uuid), private.can_upload_for_ticket(uuid) from public, anon;
grant execute on function private.can_view_ticket(uuid), private.can_upload_for_ticket(uuid) to authenticated;

create policy "closure_requests: same visibility as the ticket"
  on public.closure_requests for select to authenticated
  using ((select private.can_view_ticket(ticket_id)));
create policy "downtime_exclusions: same visibility as the ticket"
  on public.downtime_exclusions for select to authenticated
  using ((select private.can_view_ticket(ticket_id)));
create policy "attachments: same visibility as the ticket"
  on public.attachments for select to authenticated
  using ((select private.can_view_ticket(ticket_id)));

-- (The exclusion event types are added to ticket_events in the next migration.)

-- ---------------------------------------------------------------------------
-- 3. File storage: private bucket, 10 MB, images and PDF only.
--    Path layout: tickets/<ticket_id>/<random>/<file name>
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ticket-files', 'ticket-files', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Extract the ticket id from a storage path, or NULL if the path does not follow the layout.
create function private.ticket_id_from_path(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when (storage.foldername(p_name))[1] = 'tickets'
     and (storage.foldername(p_name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (storage.foldername(p_name))[2]::uuid
  end;
$$;
revoke execute on function private.ticket_id_from_path(text) from public, anon;
grant execute on function private.ticket_id_from_path(text) to authenticated;

create policy "ticket-files: upload to tickets you may act on"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'ticket-files'
    and (select private.can_upload_for_ticket(private.ticket_id_from_path(name)))
  );

create policy "ticket-files: read files of tickets you may see"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'ticket-files'
    and (select private.can_view_ticket(private.ticket_id_from_path(name)))
  );
-- No update/delete policies: uploaded evidence cannot be changed or removed by users.

-- ---------------------------------------------------------------------------
-- 4. Internal: validate a list of uploaded files and attach them.
--    p_files = [{"path": "...", "file_name": "...", "mime_type": "...", "size_bytes": 123, "kind": "site_photo"}, ...]
-- ---------------------------------------------------------------------------
create function private.attach_files(
  p_ticket_id uuid, p_files jsonb, p_actor uuid,
  p_closure_request_id uuid, p_exclusion_id uuid, p_allowed_kinds text[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  f        jsonb;
  v_path   text;
  v_kind   text;
  v_mime   text;
  v_count  integer := 0;
begin
  if p_files is null or jsonb_typeof(p_files) <> 'array' then
    return 0;
  end if;
  for f in select * from jsonb_array_elements(p_files) loop
    v_path := f->>'path';
    v_kind := f->>'kind';
    if v_kind is null or not (v_kind = any (p_allowed_kinds)) then
      raise exception 'Unknown attachment type: %.', coalesce(v_kind, '(none)');
    end if;
    if v_path is null or private.ticket_id_from_path(v_path) is distinct from p_ticket_id then
      raise exception 'Attachment is not stored under this ticket.';
    end if;
    -- The file must really exist in storage, uploaded by this person.
    select o.metadata->>'mimetype' into v_mime
    from storage.objects o
    where o.bucket_id = 'ticket-files' and o.name = v_path
      and (o.owner_id = p_actor::text or o.owner = p_actor);
    if not found then
      raise exception 'Uploaded file not found: %.', coalesce(f->>'file_name', v_path);
    end if;
    v_mime := coalesce(v_mime, f->>'mime_type');
    if v_kind = 'site_photo' and v_mime not like 'image/%' then
      raise exception 'Site photos must be images (JPG, PNG or WEBP).';
    end if;

    insert into public.attachments (ticket_id, closure_request_id, exclusion_id, kind, uploaded_by,
                                    file_path, file_name, mime_type, size_bytes)
    values (p_ticket_id, p_closure_request_id, p_exclusion_id, v_kind, p_actor,
            v_path, coalesce(nullif(btrim(f->>'file_name'), ''), 'file'), v_mime,
            nullif(f->>'size_bytes', '')::bigint);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke execute on function private.attach_files(uuid, jsonb, uuid, uuid, uuid, text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. submit_closure_request: provider (own company), ticket IN_PROGRESS.
--    All answers, >= 2 site photos and >= 1 signed beneficiary confirmation are required.
-- ---------------------------------------------------------------------------
create function public.submit_closure_request(
  p_ticket_id                 uuid,
  p_restored_at               timestamptz,
  p_problem_found             text,
  p_cause_of_outage           text,
  p_action_taken              text,
  p_beneficiary_name          text,
  p_beneficiary_position      text,
  p_beneficiary_contact_no    text,
  p_beneficiary_confirmed_at  timestamptz,
  p_files                     jsonb
)
returns public.closure_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   record;
  v_ticket  public.tickets;
  v_req     public.closure_requests;
  v_photos  integer;
  v_benef   integer;
  v_n       integer;
begin
  select * into v_actor from private.require_actor();

  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found
     or (v_actor.actor_role = 'provider' and v_ticket.provider_id is distinct from v_actor.actor_provider) then
    raise exception 'Ticket not found.';
  end if;
  if v_actor.actor_role <> 'provider' then
    raise exception 'Only the provider submits closure requests.' using errcode = '42501';
  end if;
  if v_ticket.status <> 'IN_PROGRESS' then
    raise exception 'A closure request can only be submitted while the ticket is In progress.';
  end if;

  if p_restored_at is null then raise exception 'Restored at is required.'; end if;
  if p_restored_at > now() + interval '1 minute' then raise exception 'Restored at cannot be in the future.'; end if;
  if p_restored_at < v_ticket.down_since then raise exception 'Restored at cannot be before the site went down.'; end if;
  if nullif(btrim(p_problem_found), '') is null then raise exception 'Problem found is required.'; end if;
  if nullif(btrim(p_cause_of_outage), '') is null then raise exception 'Cause of outage is required.'; end if;
  if nullif(btrim(p_action_taken), '') is null then raise exception 'Action taken is required.'; end if;
  if nullif(btrim(p_beneficiary_name), '') is null
     or nullif(btrim(p_beneficiary_position), '') is null
     or nullif(btrim(p_beneficiary_contact_no), '') is null
     or p_beneficiary_confirmed_at is null then
    raise exception 'Beneficiary name, position, contact number and confirmation time are required.';
  end if;
  if p_beneficiary_confirmed_at > now() + interval '1 minute' then
    raise exception 'Beneficiary confirmation time cannot be in the future.';
  end if;

  select count(*) filter (where e->>'kind' = 'site_photo'),
         count(*) filter (where e->>'kind' = 'beneficiary_confirmation')
    into v_photos, v_benef
  from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) e;
  if v_photos < 2 then raise exception 'At least 2 site photos are required.'; end if;
  if v_benef < 1 then raise exception 'The signed beneficiary confirmation is required.'; end if;

  insert into public.closure_requests (
    ticket_id, submitted_by, restored_at, problem_found, cause_of_outage, action_taken,
    beneficiary_name, beneficiary_position, beneficiary_contact_no, beneficiary_confirmed_at
  ) values (
    p_ticket_id, v_actor.actor_id, p_restored_at, btrim(p_problem_found), btrim(p_cause_of_outage), btrim(p_action_taken),
    btrim(p_beneficiary_name), btrim(p_beneficiary_position), btrim(p_beneficiary_contact_no), p_beneficiary_confirmed_at
  ) returning * into v_req;

  v_n := private.attach_files(p_ticket_id, p_files, v_actor.actor_id, v_req.id, null,
                              array['site_photo', 'beneficiary_confirmation', 'incident_report', 'other']);

  update public.tickets set status = 'PENDING_VERIFICATION', updated_at = now() where id = p_ticket_id;

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
  values (p_ticket_id, v_actor.actor_id, 'closure_requested', 'IN_PROGRESS', 'PENDING_VERIFICATION',
          'Restored at ' || to_char(p_restored_at at time zone 'Asia/Manila', 'Mon DD, YYYY HH24:MI') || ' (Manila). ' ||
          btrim(p_problem_found),
          jsonb_build_object('actor_label', v_actor.actor_name, 'actor_role', v_actor.actor_role,
                             'closure_request_id', v_req.id, 'restored_at', p_restored_at, 'files', v_n));
  return v_req;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. review_closure_request: DICT admin/engineer approve or reject (reason required).
--    Approve -> ticket CLOSED; restored_at and downtime_minutes (down_since -> restored_at) stored.
--    Reject  -> ticket back to IN_PROGRESS; the clock is as if it never stopped (SPEC 3 rule 4).
-- ---------------------------------------------------------------------------
create function public.review_closure_request(
  p_request_id  uuid,
  p_approve     boolean,
  p_reason      text default null
)
returns public.closure_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   record;
  v_req     public.closure_requests;
  v_ticket  public.tickets;
  v_reason  text := nullif(btrim(p_reason), '');
begin
  select * into v_actor from private.require_actor();
  if v_actor.actor_role not in ('dict_admin', 'dict_engineer') then
    raise exception 'Your role is not allowed to do this.' using errcode = '42501';
  end if;

  select * into v_req from public.closure_requests where id = p_request_id for update;
  if not found then raise exception 'Closure request not found.'; end if;
  if v_req.status <> 'pending' then raise exception 'This closure request was already reviewed.'; end if;

  select * into v_ticket from public.tickets where id = v_req.ticket_id for update;
  if v_ticket.status <> 'PENDING_VERIFICATION' then
    raise exception 'The ticket is not pending verification.';
  end if;

  if p_approve then
    update public.closure_requests
      set status = 'approved', reviewed_by = v_actor.actor_id, reviewed_at = now()
      where id = p_request_id returning * into v_req;
    update public.tickets
      set status = 'CLOSED', restored_at = v_req.restored_at,
          downtime_minutes = floor(extract(epoch from (v_req.restored_at - v_ticket.down_since)) / 60)::integer,
          closed_at = now(), closed_by = v_actor.actor_id, updated_at = now()
      where id = v_ticket.id;
    insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
    values (v_ticket.id, v_actor.actor_id, 'closure_approved', 'PENDING_VERIFICATION', 'CLOSED', v_reason,
            jsonb_build_object('actor_label', v_actor.actor_name, 'actor_role', v_actor.actor_role,
                               'closure_request_id', v_req.id, 'restored_at', v_req.restored_at));
  else
    if v_reason is null then raise exception 'A reason is required.'; end if;
    update public.closure_requests
      set status = 'rejected', reviewed_by = v_actor.actor_id, reviewed_at = now(), rejection_reason = v_reason
      where id = p_request_id returning * into v_req;
    update public.tickets set status = 'IN_PROGRESS', updated_at = now() where id = v_ticket.id;
    insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
    values (v_ticket.id, v_actor.actor_id, 'closure_rejected', 'PENDING_VERIFICATION', 'IN_PROGRESS', v_reason,
            jsonb_build_object('actor_label', v_actor.actor_name, 'actor_role', v_actor.actor_role,
                               'closure_request_id', v_req.id));
  end if;
  return v_req;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. request_exclusion: provider (own company) while the ticket is not closed/cancelled.
--    Period must lie within the downtime (down_since .. now) and not overlap another
--    pending/approved exclusion. At least one proof file is required.
-- ---------------------------------------------------------------------------
create function public.request_exclusion(
  p_ticket_id       uuid,
  p_exclusion_type  text,
  p_excluded_from   timestamptz,
  p_excluded_to     timestamptz,
  p_remarks         text,
  p_files           jsonb
)
returns public.downtime_exclusions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   record;
  v_ticket  public.tickets;
  v_ex      public.downtime_exclusions;
  v_proofs  integer;
begin
  select * into v_actor from private.require_actor();

  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found
     or (v_actor.actor_role = 'provider' and v_ticket.provider_id is distinct from v_actor.actor_provider) then
    raise exception 'Ticket not found.';
  end if;
  if v_actor.actor_role <> 'provider' then
    raise exception 'Only the provider requests exclusions.' using errcode = '42501';
  end if;
  if v_ticket.status in ('CLOSED', 'CANCELLED') then
    raise exception 'Exclusions can only be requested while the ticket is still open.';
  end if;
  if p_exclusion_type not in ('power_interruption', 'preventive_maintenance', 'force_majeure') then
    raise exception 'Choose the exclusion type.';
  end if;
  if p_excluded_from is null or p_excluded_to is null or p_excluded_to <= p_excluded_from then
    raise exception 'The exclusion end must be after its start.';
  end if;
  if p_excluded_from < v_ticket.down_since or p_excluded_to > now() + interval '1 minute' then
    raise exception 'The excluded period must be within the downtime (after "down since", not in the future).';
  end if;
  if nullif(btrim(p_remarks), '') is null then raise exception 'Remarks are required.'; end if;
  if exists (
    select 1 from public.downtime_exclusions x
    where x.ticket_id = p_ticket_id and x.status in ('pending', 'approved')
      and x.excluded_from < p_excluded_to and x.excluded_to > p_excluded_from
  ) then
    raise exception 'This period overlaps another exclusion on this ticket.';
  end if;

  select count(*) into v_proofs from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) e
  where e->>'kind' = 'exclusion_proof';
  if v_proofs < 1 then raise exception 'At least one proof file is required.'; end if;

  insert into public.downtime_exclusions (ticket_id, exclusion_type, excluded_from, excluded_to, remarks, submitted_by)
  values (p_ticket_id, p_exclusion_type, p_excluded_from, p_excluded_to, btrim(p_remarks), v_actor.actor_id)
  returning * into v_ex;

  perform private.attach_files(p_ticket_id, p_files, v_actor.actor_id, null, v_ex.id, array['exclusion_proof']);

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
  values (p_ticket_id, v_actor.actor_id, 'exclusion_requested', v_ticket.status, v_ticket.status, btrim(p_remarks),
          jsonb_build_object('actor_label', v_actor.actor_name, 'actor_role', v_actor.actor_role,
                             'exclusion_id', v_ex.id, 'exclusion_type', p_exclusion_type,
                             'excluded_from', p_excluded_from, 'excluded_to', p_excluded_to));
  return v_ex;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. review_exclusion: DICT admin/engineer approve or reject (reason required).
-- ---------------------------------------------------------------------------
create function public.review_exclusion(
  p_exclusion_id  uuid,
  p_approve       boolean,
  p_reason        text default null
)
returns public.downtime_exclusions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   record;
  v_ex      public.downtime_exclusions;
  v_status  text;
  v_reason  text := nullif(btrim(p_reason), '');
begin
  select * into v_actor from private.require_actor();
  if v_actor.actor_role not in ('dict_admin', 'dict_engineer') then
    raise exception 'Your role is not allowed to do this.' using errcode = '42501';
  end if;

  select * into v_ex from public.downtime_exclusions where id = p_exclusion_id for update;
  if not found then raise exception 'Exclusion not found.'; end if;
  if v_ex.status <> 'pending' then raise exception 'This exclusion was already reviewed.'; end if;
  if not p_approve and v_reason is null then raise exception 'A reason is required.'; end if;

  update public.downtime_exclusions
    set status = case when p_approve then 'approved' else 'rejected' end,
        reviewed_by = v_actor.actor_id, reviewed_at = now(),
        rejection_reason = case when p_approve then null else v_reason end
    where id = p_exclusion_id returning * into v_ex;

  select status into v_status from public.tickets where id = v_ex.ticket_id;
  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
  values (v_ex.ticket_id, v_actor.actor_id,
          case when p_approve then 'exclusion_approved' else 'exclusion_rejected' end,
          v_status, v_status, v_reason,
          jsonb_build_object('actor_label', v_actor.actor_name, 'actor_role', v_actor.actor_role,
                             'exclusion_id', v_ex.id));
  return v_ex;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. change_ticket_status now handles only acknowledge / start work / cancel.
--    Closure goes through submit_closure_request + review_closure_request.
-- ---------------------------------------------------------------------------
create or replace function public.change_ticket_status(
  p_ticket_id  uuid,
  p_to_status  text,
  p_remarks    text default null
)
returns public.tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    record;
  v_ticket   public.tickets;
  v_from     text;
  v_event    text;
  v_remarks  text := nullif(btrim(p_remarks), '');
begin
  select * into v_actor from private.require_actor();

  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found
     or (v_actor.actor_role = 'provider' and v_ticket.provider_id is distinct from v_actor.actor_provider) then
    raise exception 'Ticket not found.';
  end if;
  v_from := v_ticket.status;

  if v_from = 'IN_PROGRESS' and p_to_status = 'PENDING_VERIFICATION' then
    raise exception 'Use the closure request form (incident report, photos, beneficiary confirmation).';
  end if;
  if v_from = 'PENDING_VERIFICATION' and p_to_status in ('CLOSED', 'IN_PROGRESS') then
    if v_actor.actor_role not in ('dict_admin', 'dict_engineer') then
      raise exception 'Your role is not allowed to do this.' using errcode = '42501';
    end if;
    raise exception 'Approve or reject the pending closure request instead.';
  end if;

  v_event := case
    when v_from = 'OPEN'         and p_to_status = 'ACKNOWLEDGED' then 'acknowledged'
    when v_from = 'ACKNOWLEDGED' and p_to_status = 'IN_PROGRESS'  then 'status_changed'
    when v_from not in ('CLOSED', 'CANCELLED') and p_to_status = 'CANCELLED' then 'cancelled'
    else null
  end;
  if v_event is null then
    raise exception 'Cannot change status from % to %.', v_from, p_to_status;
  end if;

  if v_actor.actor_role = 'viewer'
     or (v_actor.actor_role = 'provider' and v_event not in ('acknowledged', 'status_changed')) then
    raise exception 'Your role is not allowed to do this.' using errcode = '42501';
  end if;
  if v_event = 'cancelled' and v_remarks is null then
    raise exception 'A reason is required.';
  end if;

  update public.tickets
  set status           = p_to_status,
      acknowledged_at  = case when p_to_status = 'ACKNOWLEDGED' then now() else acknowledged_at end,
      cancelled_reason = case when p_to_status = 'CANCELLED' then v_remarks else cancelled_reason end,
      updated_at       = now()
  where id = p_ticket_id
  returning * into v_ticket;

  -- Cancelling closes any pending closure request / exclusion as rejected, so nothing stays dangling.
  if v_event = 'cancelled' then
    update public.closure_requests
      set status = 'rejected', reviewed_by = v_actor.actor_id, reviewed_at = now(),
          rejection_reason = 'Ticket cancelled: ' || v_remarks
      where ticket_id = p_ticket_id and status = 'pending';
    update public.downtime_exclusions
      set status = 'rejected', reviewed_by = v_actor.actor_id, reviewed_at = now(),
          rejection_reason = 'Ticket cancelled: ' || v_remarks
      where ticket_id = p_ticket_id and status = 'pending';
  end if;

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
  values (
    p_ticket_id, v_actor.actor_id, v_event, v_from, p_to_status, v_remarks,
    jsonb_build_object('actor_label', v_actor.actor_name, 'actor_role', v_actor.actor_role)
  );

  return v_ticket;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Permissions for the new functions
-- ---------------------------------------------------------------------------
revoke execute on function
  public.submit_closure_request(uuid, timestamptz, text, text, text, text, text, text, timestamptz, jsonb),
  public.review_closure_request(uuid, boolean, text),
  public.request_exclusion(uuid, text, timestamptz, timestamptz, text, jsonb),
  public.review_exclusion(uuid, boolean, text)
  from public, anon;
grant execute on function
  public.submit_closure_request(uuid, timestamptz, text, text, text, text, text, text, timestamptz, jsonb),
  public.review_closure_request(uuid, boolean, text),
  public.request_exclusion(uuid, text, timestamptz, timestamptz, text, jsonb),
  public.review_exclusion(uuid, boolean, text)
  to authenticated;
