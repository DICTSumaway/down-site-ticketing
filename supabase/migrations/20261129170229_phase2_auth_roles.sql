-- Phase 2: users, roles, and Row-Level Security (provider isolation).
--
-- From now on each signed-in person talks to the database as themselves (role "authenticated"),
-- and the policies below decide which rows they can see.
--   dict_admin / dict_engineer / viewer : everything
--   provider                            : only their own company's providers/contracts/sites/tickets/events
-- Nobody can write to tables directly; every change goes through the functions at the bottom,
-- which check the person's role before doing anything.

-- ---------------------------------------------------------------------------
-- profiles: one row per user (id = auth user id). Created by an admin only.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  full_name    text not null check (btrim(full_name) <> ''),
  email        text not null unique,
  role         text not null check (role in ('dict_admin', 'dict_engineer', 'provider', 'viewer')),
  provider_id  uuid references public.providers (id),
  province     text,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  -- provider users must belong to a company; DICT users must not
  check ((role = 'provider') = (provider_id is not null))
);
create index profiles_provider_id_idx on public.profiles (provider_id);

-- People on tickets and in the log now point to profiles.
alter table public.tickets
  add constraint tickets_opened_by_fkey foreign key (opened_by) references public.profiles (id),
  add constraint tickets_assigned_engineer_id_fkey foreign key (assigned_engineer_id) references public.profiles (id),
  add constraint tickets_closed_by_fkey foreign key (closed_by) references public.profiles (id);
alter table public.ticket_events
  add constraint ticket_events_actor_id_fkey foreign key (actor_id) references public.profiles (id);
create index tickets_assigned_engineer_id_idx on public.tickets (assigned_engineer_id);

-- ---------------------------------------------------------------------------
-- Helper functions in a private schema (not reachable through the public API).
-- SECURITY DEFINER so they can read profiles without being blocked by RLS themselves.
-- They return NULL for unknown or deactivated users, which means "no access".
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create function private.app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid()) and active;
$$;

create function private.app_provider_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select provider_id from public.profiles where id = (select auth.uid()) and active;
$$;

create function private.is_dict()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select private.app_role()) in ('dict_admin', 'dict_engineer', 'viewer'), false);
$$;

revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Read access (SELECT) for signed-in users, filtered by RLS.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

grant select on public.providers, public.contracts, public.sites, public.tickets,
                public.ticket_events, public.profiles
  to authenticated;
grant select, insert, update, delete on public.profiles to service_role;

create policy "providers: DICT sees all, provider sees own company"
  on public.providers for select to authenticated
  using ((select private.is_dict()) or id = (select private.app_provider_id()));

create policy "contracts: DICT sees all, provider sees own company"
  on public.contracts for select to authenticated
  using ((select private.is_dict()) or provider_id = (select private.app_provider_id()));

create policy "sites: DICT sees all, provider sees own company"
  on public.sites for select to authenticated
  using ((select private.is_dict()) or provider_id = (select private.app_provider_id()));

create policy "tickets: DICT sees all, provider sees own company"
  on public.tickets for select to authenticated
  using ((select private.is_dict()) or provider_id = (select private.app_provider_id()));

create policy "ticket_events: DICT sees all, provider sees own company's tickets"
  on public.ticket_events for select to authenticated
  using (
    (select private.is_dict())
    or exists (
      select 1 from public.tickets t
      where t.id = ticket_events.ticket_id
        and t.provider_id = (select private.app_provider_id())
    )
  );

create policy "profiles: DICT sees all, everyone sees own"
  on public.profiles for select to authenticated
  using ((select private.is_dict()) or id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Replace the Phase 1 functions: the actor now comes from the login (auth.uid()),
-- never from a parameter, and each function checks the role first.
-- SECURITY DEFINER lets them write even though users have no direct write access.
-- ---------------------------------------------------------------------------
drop function public.create_ticket(uuid, text, text, timestamptz, uuid, uuid, text);
drop function public.change_ticket_status(uuid, text, text, uuid, text);
drop function public.add_ticket_comment(uuid, text, uuid, text);

-- Internal: who is calling? Raises if not signed in or deactivated.
create function private.require_actor(out actor_id uuid, out actor_role text, out actor_provider uuid, out actor_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  select p.id, p.role, p.provider_id, p.full_name
    into actor_id, actor_role, actor_provider, actor_name
  from public.profiles p
  where p.id = (select auth.uid()) and p.active;
  if actor_id is null then
    raise exception 'Not signed in, or your account is not active.' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function private.require_actor() from public, anon;
grant execute on function private.require_actor() to authenticated;

-- create_ticket: DICT admin/engineer only
create function public.create_ticket(
  p_site_id               uuid,
  p_issue_category        text,
  p_description           text default null,
  p_down_since            timestamptz default null,
  p_assigned_engineer_id  uuid default null
)
returns public.tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor     record;
  v_site      public.sites;
  v_existing  text;
  v_down      timestamptz := coalesce(p_down_since, now());
  v_ticket    public.tickets;
begin
  select * into v_actor from private.require_actor();
  if v_actor.actor_role not in ('dict_admin', 'dict_engineer') then
    raise exception 'Only DICT engineers can open tickets.' using errcode = '42501';
  end if;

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

  if p_assigned_engineer_id is not null and not exists (
    select 1 from public.profiles
    where id = p_assigned_engineer_id and active and role in ('dict_admin', 'dict_engineer')
  ) then
    raise exception 'The assigned engineer must be an active DICT engineer.';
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
    p_issue_category, nullif(btrim(p_description), ''), v_down, v_actor.actor_id, p_assigned_engineer_id
  )
  returning * into v_ticket;

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, metadata)
  values (
    v_ticket.id, v_actor.actor_id, 'created', null, 'OPEN',
    jsonb_build_object(
      'actor_label', v_actor.actor_name,
      'actor_role', v_actor.actor_role,
      'down_since', v_down,
      'issue_category', p_issue_category,
      'assigned_engineer_id', p_assigned_engineer_id
    )
  );

  return v_ticket;
end;
$$;

-- change_ticket_status: lifecycle + role rules
--   provider (own company only): OPEN->ACKNOWLEDGED, ACKNOWLEDGED->IN_PROGRESS, IN_PROGRESS->PENDING_VERIFICATION
--   dict_admin / dict_engineer : every allowed move, incl. approve, reject, cancel
--   viewer                     : nothing
create function public.change_ticket_status(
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

  -- Lock the row so two people clicking at the same time cannot both succeed.
  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found
     or (v_actor.actor_role = 'provider' and v_ticket.provider_id is distinct from v_actor.actor_provider) then
    -- Same message for "missing" and "not yours", so providers cannot probe other companies' tickets.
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

  if v_actor.actor_role = 'viewer'
     or (v_actor.actor_role = 'provider'
         and v_event not in ('acknowledged', 'status_changed', 'closure_requested')) then
    raise exception 'Your role is not allowed to do this.' using errcode = '42501';
  end if;

  if v_event in ('closure_rejected', 'cancelled') and v_remarks is null then
    raise exception 'A reason is required.';
  end if;

  update public.tickets
  set status           = p_to_status,
      acknowledged_at  = case when p_to_status = 'ACKNOWLEDGED' then now() else acknowledged_at end,
      closed_at        = case when p_to_status = 'CLOSED' then now() else closed_at end,
      closed_by        = case when p_to_status = 'CLOSED' then v_actor.actor_id else closed_by end,
      cancelled_reason = case when p_to_status = 'CANCELLED' then v_remarks else cancelled_reason end,
      updated_at       = now()
  where id = p_ticket_id
  returning * into v_ticket;

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
  values (
    p_ticket_id, v_actor.actor_id, v_event, v_from, p_to_status, v_remarks,
    jsonb_build_object('actor_label', v_actor.actor_name, 'actor_role', v_actor.actor_role)
  );

  return v_ticket;
end;
$$;

-- add_ticket_comment: DICT admin/engineer on any ticket; provider on own company's tickets.
-- SPEC 2: a provider update on an OPEN ticket acknowledges it automatically.
create function public.add_ticket_comment(
  p_ticket_id  uuid,
  p_comment    text
)
returns public.ticket_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    record;
  v_ticket   public.tickets;
  v_comment  text := nullif(btrim(p_comment), '');
  v_event    public.ticket_events;
begin
  select * into v_actor from private.require_actor();

  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found
     or (v_actor.actor_role = 'provider' and v_ticket.provider_id is distinct from v_actor.actor_provider) then
    raise exception 'Ticket not found.';
  end if;
  if v_actor.actor_role = 'viewer' then
    raise exception 'Your role is not allowed to do this.' using errcode = '42501';
  end if;
  if v_comment is null then
    raise exception 'Comment cannot be empty.';
  end if;

  if v_actor.actor_role = 'provider' and v_ticket.status = 'OPEN' then
    update public.tickets
    set status = 'ACKNOWLEDGED', acknowledged_at = now(), updated_at = now()
    where id = p_ticket_id;
    insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
    values (p_ticket_id, v_actor.actor_id, 'acknowledged', 'OPEN', 'ACKNOWLEDGED',
            'Acknowledged automatically by provider update.',
            jsonb_build_object('actor_label', v_actor.actor_name, 'actor_role', v_actor.actor_role, 'auto', true));
    v_ticket.status := 'ACKNOWLEDGED';
  end if;

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
  values (p_ticket_id, v_actor.actor_id, 'comment', v_ticket.status, v_ticket.status, v_comment,
          jsonb_build_object('actor_label', v_actor.actor_name, 'actor_role', v_actor.actor_role))
  returning * into v_event;

  return v_event;
end;
$$;

-- Only signed-in users may call the ticket functions; each function checks the role itself.
revoke execute on function
  public.create_ticket(uuid, text, text, timestamptz, uuid),
  public.change_ticket_status(uuid, text, text),
  public.add_ticket_comment(uuid, text)
  from public, anon;
grant execute on function
  public.create_ticket(uuid, text, text, timestamptz, uuid),
  public.change_ticket_status(uuid, text, text),
  public.add_ticket_comment(uuid, text)
  to authenticated;

-- next_ticket_no is only used inside create_ticket (which runs as its owner).
revoke execute on function public.next_ticket_no() from public, anon, authenticated, service_role;
