-- Phase 5: SLA levels, settings, monthly breach check, and the 15-minute scheduler (SPEC Section 4).
-- The scheduler records escalations / follow-ups / reminders in the ticket timeline with the
-- intended recipients. Sending the emails is Phase 6.

-- ---------------------------------------------------------------------------
-- 1. SLA levels (editable by dict_admin)
-- Recipient keys: provider_noc, provider_account_manager, provider_management,
--                 assigned_engineer, provincial_engineer, tod_chief, dict_admin
-- ---------------------------------------------------------------------------
create table public.sla_levels (
  level                    smallint primary key check (level between 1 and 3),
  name                     text not null,
  trigger_hours            numeric(8,2) not null check (trigger_hours >= 0),
  followup_interval_hours  numeric(8,2) not null check (followup_interval_hours > 0),
  to_recipients            text[] not null default '{}',
  cc_recipients            text[] not null default '{}',
  updated_at               timestamptz not null default now(),
  updated_by               uuid references public.profiles (id),
  check (to_recipients <@ array['provider_noc','provider_account_manager','provider_management',
                                'assigned_engineer','provincial_engineer','tod_chief','dict_admin']),
  check (cc_recipients <@ array['provider_noc','provider_account_manager','provider_management',
                                'assigned_engineer','provincial_engineer','tod_chief','dict_admin'])
);

insert into public.sla_levels (level, name, trigger_hours, followup_interval_hours, to_recipients, cc_recipients) values
  (1, 'L1', 0,  4,  array['provider_noc'],             array['assigned_engineer']),
  (2, 'L2', 24, 8,  array['provider_account_manager'], array['assigned_engineer','provincial_engineer']),
  (3, 'L3', 48, 24, array['provider_management'],      array['assigned_engineer','provincial_engineer','tod_chief']);

-- ---------------------------------------------------------------------------
-- 2. Settings (key/value, editable by dict_admin). Email mode/test address come in Phase 6.
-- ---------------------------------------------------------------------------
create table public.settings (
  key          text primary key,
  value        jsonb not null,
  description  text,
  updated_at   timestamptz not null default now(),
  updated_by   uuid references public.profiles (id)
);

insert into public.settings (key, value, description) values
  ('ack_reminder_hours',          '2'::jsonb,  'Remind the provider NOC if a ticket is still OPEN (not acknowledged) after this many hours.'),
  ('verification_deadline_hours', '24'::jsonb, 'DICT must review a closure request within this many hours; then the engineer is reminded, and after the same time again the admin.'),
  ('tod_chief_email',             '""'::jsonb, 'TOD Chief email address (CC at L3).'),
  ('provincial_engineer_emails',  '{}'::jsonb, 'Provincial engineer email per province (CC from L2).');

-- ---------------------------------------------------------------------------
-- 3. Scheduler run log (so you can see it ran by itself)
-- ---------------------------------------------------------------------------
create table public.scheduler_runs (
  id                    bigint generated always as identity primary key,
  ran_at                timestamptz not null default now(),
  as_of                 timestamptz not null,
  triggered_by          text not null check (triggered_by in ('cron', 'manual', 'test')),
  tickets_checked       integer not null default 0,
  escalations           integer not null default 0,
  followups             integer not null default 0,
  ack_reminders         integer not null default 0,
  verification_overdue  integer not null default 0,
  breaches_flagged      integer not null default 0,
  duration_ms           integer
);
create index scheduler_runs_ran_at_idx on public.scheduler_runs (ran_at desc);

alter table public.sla_levels     enable row level security;
alter table public.settings       enable row level security;
alter table public.scheduler_runs enable row level security;
revoke all on public.sla_levels, public.settings, public.scheduler_runs from anon, authenticated;
grant select on public.sla_levels, public.settings, public.scheduler_runs to authenticated;
grant all on public.sla_levels, public.settings to service_role;
grant select on public.scheduler_runs to service_role;

create policy "sla_levels: readable by signed-in users"
  on public.sla_levels for select to authenticated using (true);
create policy "settings: DICT only"
  on public.settings for select to authenticated using ((select private.is_dict()));
create policy "scheduler_runs: DICT only"
  on public.scheduler_runs for select to authenticated using ((select private.is_dict()));

-- ---------------------------------------------------------------------------
-- 4. Monthly per-site downtime in SQL (same rules as src/lib/reports/monthly.ts, SPEC 3A).
--    SECURITY INVOKER: a signed-in user only counts tickets they may see (RLS).
-- ---------------------------------------------------------------------------
create function public.site_month_downtime(
  p_site_id  uuid,
  p_year     integer,
  p_month    integer,
  p_now      timestamptz default now()
)
returns table (gross_minutes integer, excluded_minutes integer, net_minutes integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select make_timestamptz(p_year, p_month, 1, 0, 0, 0, 'Asia/Manila') as m_start,
           make_timestamptz(p_year, p_month, 1, 0, 0, 0, 'Asia/Manila') + interval '1 month' as m_end
  ),
  t as (
    select tk.id,
           greatest(tk.down_since, b.m_start) as a,
           least(coalesce(tk.restored_at,
                          case when tk.status = 'CLOSED' then tk.closed_at end,
                          p_now),
                 b.m_end, p_now) as z
    from public.tickets tk, bounds b
    where tk.site_id = p_site_id and tk.status <> 'CANCELLED'
  ),
  tv as (select id, tstzrange(a, z) as r from t where z > a),
  down as (select range_agg(r) as mr from tv),
  ex as (
    select range_agg(tstzrange(x.excluded_from, x.excluded_to) * tv.r) as mr
    from public.downtime_exclusions x
    join tv on tv.id = x.ticket_id
    where x.status = 'approved'
      and x.excluded_to > x.excluded_from
      and not isempty(tstzrange(x.excluded_from, x.excluded_to) * tv.r)
  ),
  mins as (
    select
      coalesce((select floor(sum(extract(epoch from upper(r) - lower(r))) / 60)
                from down, unnest(down.mr) as r), 0)::integer as gross,
      coalesce((select floor(sum(extract(epoch from upper(r) - lower(r))) / 60)
                from down, ex, unnest(ex.mr * down.mr) as r), 0)::integer as excl
  )
  select gross, least(gross, excl), gross - least(gross, excl) from mins;
$$;
revoke execute on function public.site_month_downtime(uuid, integer, integer, timestamptz) from public, anon;
grant execute on function public.site_month_downtime(uuid, integer, integer, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The scheduler. Idempotent: an advisory lock prevents overlapping runs; each escalation /
--    follow-up updates the ticket in the same transaction; one-time reminders check the log first.
--    p_now and p_ticket_id exist only so automated tests can simulate time on one test ticket.
-- ---------------------------------------------------------------------------
create function private.run_sla_scheduler(
  p_now        timestamptz default now(),
  p_ticket_id  uuid default null,
  p_trigger    text default 'cron'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t              public.tickets;
  v_started      timestamptz := clock_timestamp();
  v_ack_h        numeric := coalesce((select (value #>> '{}')::numeric from public.settings where key = 'ack_reminder_hours'), 2);
  v_ver_h        numeric := coalesce((select (value #>> '{}')::numeric from public.settings where key = 'verification_deadline_hours'), 24);
  v_allowance    integer := coalesce((select downtime_to_min from public.service_credit_bands where credit_percent = 0
                                      order by downtime_from_min limit 1), 2160);
  v_local        timestamp := p_now at time zone 'Asia/Manila';
  v_elapsed_h    numeric;
  v_level        smallint;
  v_lv           public.sla_levels;
  v_req          public.closure_requests;
  v_net          integer;
  v_checked      integer := 0;
  v_esc          integer := 0;
  v_fu           integer := 0;
  v_ack          integer := 0;
  v_over         integer := 0;
  v_breach       integer := 0;
  v_summary      jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('sla_scheduler')) then
    return jsonb_build_object('skipped', true, 'reason', 'another run is in progress');
  end if;

  for t in
    select * from public.tickets
    where status in ('OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'PENDING_VERIFICATION')
      and (p_ticket_id is null or id = p_ticket_id)
      and down_since <= p_now
    order by down_since
    for update skip locked
  loop
    v_checked := v_checked + 1;
    v_elapsed_h := extract(epoch from (p_now - t.down_since)) / 3600.0;
    select coalesce(max(level), 1) into v_level from public.sla_levels where trigger_hours <= v_elapsed_h;

    if t.status <> 'PENDING_VERIFICATION' then
      -- (a) Escalation to a higher level (never goes down).
      if v_level > t.current_level then
        select * into v_lv from public.sla_levels where level = v_level;
        update public.tickets set current_level = v_level, last_followup_at = p_now, updated_at = now() where id = t.id;
        insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
        values (t.id, null, 'escalated', t.status, t.status,
                format('Escalated L%s → L%s (%s h since down).', t.current_level, v_level, round(v_elapsed_h, 1)),
                jsonb_build_object('actor_label', 'SLA scheduler', 'from_level', t.current_level, 'to_level', v_level,
                                   'to', v_lv.to_recipients, 'cc', v_lv.cc_recipients, 'as_of', p_now,
                                   'email', 'pending (Phase 6)'));
        v_esc := v_esc + 1;
      else
        -- (b) Follow-up at the current level's interval (counted from the last follow-up, or the opening).
        select * into v_lv from public.sla_levels where level = t.current_level;
        if p_now - coalesce(t.last_followup_at, t.opened_at) >= make_interval(secs => v_lv.followup_interval_hours * 3600) then
          update public.tickets set last_followup_at = p_now, updated_at = now() where id = t.id;
          insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
          values (t.id, null, 'followup_sent', t.status, t.status,
                  format('L%s follow-up (every %s h).', t.current_level, v_lv.followup_interval_hours),
                  jsonb_build_object('actor_label', 'SLA scheduler', 'kind', 'followup', 'level', t.current_level,
                                     'to', v_lv.to_recipients, 'cc', v_lv.cc_recipients, 'as_of', p_now,
                                     'email', 'pending (Phase 6)'));
          v_fu := v_fu + 1;
        end if;
      end if;

      -- (c) One-time acknowledgement reminder.
      if t.status = 'OPEN'
         and p_now - t.opened_at >= make_interval(secs => v_ack_h * 3600)
         and not exists (select 1 from public.ticket_events e
                         where e.ticket_id = t.id and e.event_type = 'followup_sent' and e.metadata->>'kind' = 'ack_reminder') then
        insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
        values (t.id, null, 'followup_sent', t.status, t.status,
                format('Not acknowledged after %s h: reminder to the provider NOC.', v_ack_h),
                jsonb_build_object('actor_label', 'SLA scheduler', 'kind', 'ack_reminder',
                                   'to', array['provider_noc'], 'cc', array[]::text[], 'as_of', p_now,
                                   'email', 'pending (Phase 6)'));
        v_ack := v_ack + 1;
      end if;
    else
      -- (d) PENDING_VERIFICATION: provider follow-ups pause; DICT verification deadline instead.
      select * into v_req from public.closure_requests where ticket_id = t.id and status = 'pending';
      if found then
        if p_now - v_req.submitted_at >= make_interval(secs => v_ver_h * 3600)
           and not exists (select 1 from public.ticket_events e
                           where e.ticket_id = t.id and e.event_type = 'verification_overdue'
                             and e.metadata->>'closure_request_id' = v_req.id::text and e.metadata->>'stage' = '1') then
          insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
          values (t.id, null, 'verification_overdue', t.status, t.status,
                  format('Closure request not reviewed after %s h: reminder to the assigned engineer.', v_ver_h),
                  jsonb_build_object('actor_label', 'SLA scheduler', 'stage', 1, 'closure_request_id', v_req.id,
                                     'to', array['assigned_engineer'], 'cc', array[]::text[], 'as_of', p_now,
                                     'email', 'pending (Phase 6)'));
          v_over := v_over + 1;
        end if;
        if p_now - v_req.submitted_at >= make_interval(secs => 2 * v_ver_h * 3600)
           and not exists (select 1 from public.ticket_events e
                           where e.ticket_id = t.id and e.event_type = 'verification_overdue'
                             and e.metadata->>'closure_request_id' = v_req.id::text and e.metadata->>'stage' = '2') then
          insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
          values (t.id, null, 'verification_overdue', t.status, t.status,
                  format('Closure request still not reviewed after %s h: escalated to the DICT admin.', 2 * v_ver_h),
                  jsonb_build_object('actor_label', 'SLA scheduler', 'stage', 2, 'closure_request_id', v_req.id,
                                     'to', array['dict_admin'], 'cc', array['assigned_engineer'], 'as_of', p_now,
                                     'email', 'pending (Phase 6)'));
          v_over := v_over + 1;
        end if;
      end if;
    end if;

    -- (e) Breach flag: the site's net downtime this month (SPEC 3A) is over the 0% band.
    if not t.sla_breached then
      select d.net_minutes into v_net
      from public.site_month_downtime(t.site_id, extract(year from v_local)::integer, extract(month from v_local)::integer, p_now) d;
      if v_net > v_allowance then
        update public.tickets set sla_breached = true, updated_at = now() where id = t.id;
        v_breach := v_breach + 1;
      end if;
    end if;
  end loop;

  insert into public.scheduler_runs (as_of, triggered_by, tickets_checked, escalations, followups, ack_reminders,
                                     verification_overdue, breaches_flagged, duration_ms)
  values (p_now, p_trigger, v_checked, v_esc, v_fu, v_ack, v_over, v_breach,
          (extract(epoch from clock_timestamp() - v_started) * 1000)::integer);

  v_summary := jsonb_build_object('as_of', p_now, 'tickets_checked', v_checked, 'escalations', v_esc,
                                  'followups', v_fu, 'ack_reminders', v_ack, 'verification_overdue', v_over,
                                  'breaches_flagged', v_breach);
  return v_summary;
end;
$$;
revoke execute on function private.run_sla_scheduler(timestamptz, uuid, text) from public, anon, authenticated;

-- "Run now" button for the DICT admin (real time only).
create function public.run_sla_scheduler_now()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select private.app_role()), '') <> 'dict_admin' then
    raise exception 'Only the DICT admin can run the scheduler.' using errcode = '42501';
  end if;
  return private.run_sla_scheduler(now(), null, 'manual');
end;
$$;
revoke execute on function public.run_sla_scheduler_now() from public, anon;
grant execute on function public.run_sla_scheduler_now() to authenticated;

-- For automated tests only (secret key): simulate time on ONE ticket.
create function public.run_sla_scheduler_test(p_ticket_id uuid, p_now timestamptz)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.run_sla_scheduler(p_now, p_ticket_id, 'test');
$$;
revoke execute on function public.run_sla_scheduler_test(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.run_sla_scheduler_test(uuid, timestamptz) to service_role;

-- Scheduler status for the settings page (cron job + last runs).
create function public.scheduler_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v jsonb;
begin
  if not coalesce((select private.is_dict()), false) then
    raise exception 'DICT only.' using errcode = '42501';
  end if;
  select jsonb_build_object('schedule', j.schedule, 'active', j.active) into v
  from cron.job j where j.jobname = 'sla-scheduler';
  return coalesce(v, jsonb_build_object('schedule', null, 'active', false));
end;
$$;
revoke execute on function public.scheduler_status() from public, anon;
grant execute on function public.scheduler_status() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Admin edits (validated, dict_admin only)
-- ---------------------------------------------------------------------------
create function public.update_sla_level(
  p_level smallint, p_trigger_hours numeric, p_followup_hours numeric, p_to text[], p_cc text[]
)
returns public.sla_levels
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_row   public.sla_levels;
begin
  select * into v_actor from private.require_actor();
  if v_actor.actor_role <> 'dict_admin' then
    raise exception 'Only the DICT admin can change SLA levels.' using errcode = '42501';
  end if;
  if p_level = 1 and p_trigger_hours <> 0 then raise exception 'L1 starts when the ticket opens (0 h).'; end if;
  if p_followup_hours is null or p_followup_hours < 0.01 then raise exception 'Follow-up interval must be at least 0.01 h.'; end if;
  if coalesce(array_length(p_to, 1), 0) = 0 then raise exception 'Choose at least one "To" recipient.'; end if;

  update public.sla_levels
    set trigger_hours = p_trigger_hours, followup_interval_hours = p_followup_hours,
        to_recipients = p_to, cc_recipients = coalesce(p_cc, '{}'), updated_at = now(), updated_by = v_actor.actor_id
    where level = p_level returning * into v_row;
  if not found then raise exception 'Unknown level.'; end if;

  if exists (select 1 from public.sla_levels a join public.sla_levels b on b.level = a.level + 1
             where b.trigger_hours <= a.trigger_hours) then
    raise exception 'Trigger hours must increase: L1 < L2 < L3.';
  end if;
  return v_row;
end;
$$;

create function public.update_setting(p_key text, p_value jsonb)
returns public.settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_row   public.settings;
  k       text;
begin
  select * into v_actor from private.require_actor();
  if v_actor.actor_role <> 'dict_admin' then
    raise exception 'Only the DICT admin can change settings.' using errcode = '42501';
  end if;
  if p_key in ('ack_reminder_hours', 'verification_deadline_hours') then
    if jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::numeric < 0.01 then
      raise exception '% must be a number of hours (at least 0.01).', p_key;
    end if;
  elsif p_key = 'tod_chief_email' then
    if jsonb_typeof(p_value) <> 'string'
       or ((p_value #>> '{}') <> '' and (p_value #>> '{}') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
      raise exception 'Enter a valid email address (or leave it empty).';
    end if;
  elsif p_key = 'provincial_engineer_emails' then
    if jsonb_typeof(p_value) <> 'object' then raise exception 'Expected one email per province.'; end if;
    for k in select jsonb_object_keys(p_value) loop
      if jsonb_typeof(p_value->k) <> 'string'
         or ((p_value->>k) <> '' and (p_value->>k) !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
        raise exception 'Invalid email for %.', k;
      end if;
    end loop;
  else
    raise exception 'Unknown setting %.', p_key;
  end if;

  update public.settings set value = p_value, updated_at = now(), updated_by = v_actor.actor_id
    where key = p_key returning * into v_row;
  return v_row;
end;
$$;

-- Replace all service credit bands at once; they must cover 0 → "and above" with no gaps.
create function public.update_service_credit_bands(p_bands jsonb)
returns setof public.service_credit_bands
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  record;
  b        jsonb;
  v_prev   integer := -1;
  v_credit numeric := -1;
  v_n      integer := 0;
  v_last   boolean := false;
begin
  select * into v_actor from private.require_actor();
  if v_actor.actor_role <> 'dict_admin' then
    raise exception 'Only the DICT admin can change the service credit bands.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_bands) <> 'array' or jsonb_array_length(p_bands) < 2 then
    raise exception 'Enter at least two bands.';
  end if;

  for b in select * from jsonb_array_elements(p_bands) loop
    v_n := v_n + 1;
    if v_last then raise exception 'Only the last band may be "and above".'; end if;
    if (b->>'downtime_from_min')::integer <> v_prev + 1 then
      raise exception 'Band % must start at % min (no gaps or overlaps).', v_n, v_prev + 1;
    end if;
    if (b->>'credit_percent')::numeric < v_credit then raise exception 'Service credit must not decrease.'; end if;
    if nullif(b->>'downtime_to_min', '') is null then
      v_last := true;
    else
      if (b->>'downtime_to_min')::integer < (b->>'downtime_from_min')::integer then
        raise exception 'Band %: "to" must be at least "from".', v_n;
      end if;
      v_prev := (b->>'downtime_to_min')::integer;
    end if;
    v_credit := (b->>'credit_percent')::numeric;
  end loop;
  if not v_last then raise exception 'The last band must be "and above" (leave "to" empty).'; end if;

  delete from public.service_credit_bands;
  insert into public.service_credit_bands (downtime_from_min, downtime_to_min, availability_label, credit_percent, extension_days)
  select (e->>'downtime_from_min')::integer,
         nullif(e->>'downtime_to_min', '')::integer,
         coalesce(nullif(btrim(e->>'availability_label'), ''), '—'),
         (e->>'credit_percent')::numeric,
         (e->>'extension_days')::integer
  from jsonb_array_elements(p_bands) e;

  return query select * from public.service_credit_bands order by downtime_from_min;
end;
$$;

revoke execute on function
  public.update_sla_level(smallint, numeric, numeric, text[], text[]),
  public.update_setting(text, jsonb),
  public.update_service_credit_bands(jsonb)
  from public, anon;
grant execute on function
  public.update_sla_level(smallint, numeric, numeric, text[], text[]),
  public.update_setting(text, jsonb),
  public.update_service_credit_bands(jsonb)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Run it every 15 minutes (pg_cron runs as the database owner).
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('sla-scheduler', '*/15 * * * *', $cron$select private.run_sla_scheduler(now(), null, 'cron')$cron$);
