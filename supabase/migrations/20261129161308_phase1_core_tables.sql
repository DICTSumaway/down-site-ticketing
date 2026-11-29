-- Phase 1: core tables for providers, contracts, sites, tickets and the ticket event log.
-- All timestamps are timestamptz (stored in UTC). The app displays them in Asia/Manila.

-- ---------------------------------------------------------------------------
-- providers: ISPs / service providers
-- ---------------------------------------------------------------------------
create table public.providers (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null unique,
  short_code            text not null unique,
  noc_email             text,
  account_manager_email text,
  management_email      text,
  phone                 text,
  active                boolean not null default true,
  created_at            timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- contracts: one provider can have several contracts / programs
-- ---------------------------------------------------------------------------
create table public.contracts (
  id                     uuid primary key default gen_random_uuid(),
  provider_id            uuid not null references public.providers (id),
  name                   text not null unique,
  program                text not null
    check (program in ('PIALEOS', 'PICS', 'SINAG', 'SUCs', 'PROVINET', 'other')),
  restoration_sla_hours  integer not null check (restoration_sla_hours > 0),
  start_date             date,
  end_date               date,
  active                 boolean not null default true,
  created_at             timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index contracts_provider_id_idx on public.contracts (provider_id);

-- ---------------------------------------------------------------------------
-- sites: Free Wi-Fi sites
-- ---------------------------------------------------------------------------
create table public.sites (
  id            uuid primary key default gen_random_uuid(),
  site_code     text not null unique,
  site_name     text not null,
  province      text not null,
  municipality  text not null,
  barangay      text,
  site_type     text,
  contract_id   uuid references public.contracts (id),
  provider_id   uuid not null references public.providers (id),
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
create index sites_provider_id_idx on public.sites (provider_id);
create index sites_contract_id_idx on public.sites (contract_id);
create index sites_province_idx on public.sites (province);

-- ---------------------------------------------------------------------------
-- ticket_counters: yearly running number for ticket_no (R3-YYYY-NNNNN)
-- ---------------------------------------------------------------------------
create table public.ticket_counters (
  year     integer primary key,
  last_no  integer not null default 0
);

-- ---------------------------------------------------------------------------
-- tickets
-- opened_by / assigned_engineer_id / closed_by will point to profiles in Phase 2.
-- ---------------------------------------------------------------------------
create table public.tickets (
  id                    uuid primary key default gen_random_uuid(),
  ticket_no             text not null unique check (ticket_no ~ '^R3-[0-9]{4}-[0-9]{5}$'),
  site_id               uuid not null references public.sites (id),
  provider_id           uuid not null references public.providers (id),
  contract_id           uuid references public.contracts (id),
  status                text not null default 'OPEN'
    check (status in ('OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'CLOSED', 'CANCELLED')),
  issue_category        text not null
    check (issue_category in ('no_internet', 'equipment', 'power', 'other')),
  description           text,
  down_since            timestamptz not null default now(),
  opened_at             timestamptz not null default now(),
  opened_by             uuid,
  assigned_engineer_id  uuid,
  acknowledged_at       timestamptz,
  current_level         smallint not null default 1 check (current_level between 1 and 3),
  last_followup_at      timestamptz,
  sla_breached          boolean not null default false,
  downtime_minutes      integer check (downtime_minutes >= 0),
  restored_at           timestamptz,
  closed_at             timestamptz,
  closed_by             uuid,
  cancelled_reason      text,
  previous_ticket_id    uuid references public.tickets (id),
  updated_at            timestamptz not null default now(),
  check (restored_at is null or restored_at >= down_since)
);
create index tickets_status_idx on public.tickets (status);
create index tickets_site_id_idx on public.tickets (site_id);
create index tickets_provider_id_idx on public.tickets (provider_id);
create index tickets_contract_id_idx on public.tickets (contract_id);
create index tickets_down_since_idx on public.tickets (down_since);

-- A site can have only one active (not closed / not cancelled) ticket at a time.
create unique index tickets_one_active_per_site_idx
  on public.tickets (site_id)
  where status not in ('CLOSED', 'CANCELLED');

-- ---------------------------------------------------------------------------
-- ticket_events: append-only audit log (no updates, no deletes)
-- actor_id null = system (or, in Phase 1, the dev user before login exists).
-- ---------------------------------------------------------------------------
create table public.ticket_events (
  id           bigint generated always as identity primary key,
  ticket_id    uuid not null references public.tickets (id),
  actor_id     uuid,
  event_type   text not null check (event_type in (
                 'created', 'edited', 'acknowledged', 'status_changed', 'comment',
                 'attachment_added', 'closure_requested', 'closure_approved',
                 'closure_rejected', 'escalated', 'followup_sent',
                 'verification_overdue', 'cancelled')),
  from_status  text,
  to_status    text,
  remarks      text,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index ticket_events_ticket_id_idx on public.ticket_events (ticket_id, created_at);

create function public.prevent_ticket_event_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'ticket_events is append-only: % is not allowed', tg_op;
end;
$$;

create trigger ticket_events_no_update_delete
  before update or delete on public.ticket_events
  for each row execute function public.prevent_ticket_event_changes();

create trigger ticket_events_no_truncate
  before truncate on public.ticket_events
  for each statement execute function public.prevent_ticket_event_changes();
