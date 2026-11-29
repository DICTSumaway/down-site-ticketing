-- Phase 1: database functions that change tickets.
-- Each function changes the ticket AND writes the ticket_events row in one transaction,
-- so the timeline can never get out of sync with the ticket.
-- The allowed status changes (SPEC.md Section 2) are enforced here, not only in the UI.

-- ---------------------------------------------------------------------------
-- next_ticket_no(): R3-YYYY-NNNNN, year in Asia/Manila, counter restarts each year
-- ---------------------------------------------------------------------------
create function public.next_ticket_no()
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_year integer := extract(year from (now() at time zone 'Asia/Manila'))::integer;
  v_no   integer;
begin
  insert into public.ticket_counters (year, last_no)
  values (v_year, 1)
  on conflict (year) do update set last_no = public.ticket_counters.last_no + 1
  returning last_no into v_no;

  if v_no > 99999 then
    raise exception 'Ticket number limit reached for year %', v_year;
  end if;

  return format('R3-%s-%s', v_year, lpad(v_no::text, 5, '0'));
end;
$$;

-- ---------------------------------------------------------------------------
-- create_ticket(): opens a ticket for a site; provider and contract come from the site
-- ---------------------------------------------------------------------------
create function public.create_ticket(
  p_site_id               uuid,
  p_issue_category        text,
  p_description           text default null,
  p_down_since            timestamptz default null,
  p_assigned_engineer_id  uuid default null,
  p_actor_id              uuid default null,
  p_actor_label           text default null
)
returns public.tickets
language plpgsql
set search_path = ''
as $$
declare
  v_site      public.sites;
  v_existing  text;
  v_down      timestamptz := coalesce(p_down_since, now());
  v_ticket    public.tickets;
begin
  select * into v_site from public.sites where id = p_site_id;
  if not found then
    raise exception 'Site not found.';
  end if;
  if not v_site.active then
    raise exception 'Site % is inactive.', v_site.site_code;
  end if;
  if v_down > now() + interval '1 minute' then
    raise exception '"Down since" cannot be in the future.';
  end if;

  select ticket_no into v_existing
  from public.tickets
  where site_id = p_site_id and status not in ('CLOSED', 'CANCELLED')
  limit 1;
  if v_existing is not null then
    raise exception 'Site % already has an active ticket (%).', v_site.site_code, v_existing;
  end if;

  insert into public.tickets (
    ticket_no, site_id, provider_id, contract_id, issue_category, description,
    down_since, opened_by, assigned_engineer_id
  )
  values (
    public.next_ticket_no(), v_site.id, v_site.provider_id, v_site.contract_id,
    p_issue_category, nullif(btrim(p_description), ''), v_down, p_actor_id, p_assigned_engineer_id
  )
  returning * into v_ticket;

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, metadata)
  values (
    v_ticket.id, p_actor_id, 'created', null, 'OPEN',
    jsonb_build_object(
      'actor_label', p_actor_label,
      'down_since', v_down,
      'issue_category', p_issue_category
    )
  );

  return v_ticket;
end;
$$;

-- ---------------------------------------------------------------------------
-- change_ticket_status(): moves a ticket along the lifecycle
--   OPEN -> ACKNOWLEDGED -> IN_PROGRESS -> PENDING_VERIFICATION -> CLOSED
--   PENDING_VERIFICATION -> IN_PROGRESS   (rejected; reason required)
--   any non-closed, non-cancelled -> CANCELLED  (reason required)
-- ---------------------------------------------------------------------------
create function public.change_ticket_status(
  p_ticket_id    uuid,
  p_to_status    text,
  p_remarks      text default null,
  p_actor_id     uuid default null,
  p_actor_label  text default null
)
returns public.tickets
language plpgsql
set search_path = ''
as $$
declare
  v_ticket   public.tickets;
  v_from     text;
  v_event    text;
  v_remarks  text := nullif(btrim(p_remarks), '');
begin
  -- Lock the row so two people clicking at the same time cannot both succeed.
  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'Ticket not found.';
  end if;
  v_from := v_ticket.status;

  v_event := case
    when v_from = 'OPEN'                 and p_to_status = 'ACKNOWLEDGED'         then 'acknowledged'
    when v_from = 'ACKNOWLEDGED'         and p_to_status = 'IN_PROGRESS'          then 'status_changed'
    when v_from = 'IN_PROGRESS'          and p_to_status = 'PENDING_VERIFICATION' then 'closure_requested'
    when v_from = 'PENDING_VERIFICATION' and p_to_status = 'CLOSED'               then 'closure_approved'
    when v_from = 'PENDING_VERIFICATION' and p_to_status = 'IN_PROGRESS'          then 'closure_rejected'
    when v_from not in ('CLOSED', 'CANCELLED') and p_to_status = 'CANCELLED'      then 'cancelled'
    else null
  end;

  if v_event is null then
    raise exception 'Cannot change status from % to %.', v_from, p_to_status;
  end if;

  if v_event in ('closure_rejected', 'cancelled') and v_remarks is null then
    raise exception 'A reason is required.';
  end if;

  update public.tickets
  set status           = p_to_status,
      acknowledged_at  = case when p_to_status = 'ACKNOWLEDGED' then now() else acknowledged_at end,
      closed_at        = case when p_to_status = 'CLOSED' then now() else closed_at end,
      closed_by        = case when p_to_status = 'CLOSED' then p_actor_id else closed_by end,
      cancelled_reason = case when p_to_status = 'CANCELLED' then v_remarks else cancelled_reason end,
      updated_at       = now()
  where id = p_ticket_id
  returning * into v_ticket;

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
  values (
    p_ticket_id, p_actor_id, v_event, v_from, p_to_status, v_remarks,
    jsonb_build_object('actor_label', p_actor_label)
  );

  return v_ticket;
end;
$$;

-- ---------------------------------------------------------------------------
-- add_ticket_comment(): adds a comment to the timeline
-- ---------------------------------------------------------------------------
create function public.add_ticket_comment(
  p_ticket_id    uuid,
  p_comment      text,
  p_actor_id     uuid default null,
  p_actor_label  text default null
)
returns public.ticket_events
language plpgsql
set search_path = ''
as $$
declare
  v_status  text;
  v_comment text := nullif(btrim(p_comment), '');
  v_event   public.ticket_events;
begin
  select status into v_status from public.tickets where id = p_ticket_id;
  if not found then
    raise exception 'Ticket not found.';
  end if;
  if v_comment is null then
    raise exception 'Comment cannot be empty.';
  end if;

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
  values (p_ticket_id, p_actor_id, 'comment', v_status, v_status, v_comment,
          jsonb_build_object('actor_label', p_actor_label))
  returning * into v_event;

  return v_event;
end;
$$;
