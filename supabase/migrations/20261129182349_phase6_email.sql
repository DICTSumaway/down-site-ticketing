-- Phase 6: email module (SPEC Section 4).
-- Every emailable event in ticket_events produces one row in email_log (rendered subject/body,
-- resolved recipients) and one 'email' event in the ticket timeline.
--   mode log      -> status 'logged'  (never sent)
--   mode redirect -> status 'queued'  To = the test address only, CC empty (real recipients kept in intended_*)
--   mode live     -> status 'queued'  real recipients
-- The app server sends queued rows only if its own EMAIL_MODE (.env.local) also allows it.

-- ---------------------------------------------------------------------------
-- 1. Settings and the 'email' event type
-- ---------------------------------------------------------------------------
insert into public.settings (key, value, description) values
  ('email_mode',         '"log"'::jsonb, 'log = record only, never send; redirect = send everything to the test address only; live = send to real recipients.'),
  ('email_test_address', '""'::jsonb,    'The only address that receives email in redirect mode.'),
  ('app_base_url',       '"http://localhost:3000"'::jsonb, 'Address of this app, used for the ticket link in emails.')
on conflict (key) do nothing;

alter table public.ticket_events drop constraint ticket_events_event_type_check;
alter table public.ticket_events add constraint ticket_events_event_type_check check (event_type in (
  'created', 'edited', 'acknowledged', 'status_changed', 'comment',
  'attachment_added', 'closure_requested', 'closure_approved', 'closure_rejected',
  'exclusion_requested', 'exclusion_approved', 'exclusion_rejected',
  'escalated', 'followup_sent', 'verification_overdue', 'cancelled', 'email'));

-- ---------------------------------------------------------------------------
-- 2. email_log
-- ---------------------------------------------------------------------------
create table public.email_log (
  id                   uuid primary key default gen_random_uuid(),
  ticket_id            uuid references public.tickets (id),
  event_id             bigint references public.ticket_events (id),
  event                text not null,
  to_addresses         text[] not null default '{}',
  cc_addresses         text[] not null default '{}',
  intended_to          text[] not null default '{}',
  intended_cc          text[] not null default '{}',
  missing_recipients   text[] not null default '{}',
  subject              text not null,
  body                 text not null,
  mode                 text not null check (mode in ('log', 'redirect', 'live')),
  status               text not null check (status in ('logged', 'queued', 'sending', 'sent', 'failed', 'skipped')),
  error                text,
  attempts             integer not null default 0,
  provider_message_id  text,
  created_at           timestamptz not null default now(),
  sent_at              timestamptz
);
create index email_log_created_at_idx on public.email_log (created_at desc);
create index email_log_status_idx on public.email_log (status) where status in ('queued', 'sending', 'failed');
create index email_log_ticket_id_idx on public.email_log (ticket_id);

alter table public.email_log enable row level security;
revoke all on public.email_log from anon, authenticated;
grant select on public.email_log to authenticated;
grant select, insert, update on public.email_log to service_role;
create policy "email_log: DICT only"
  on public.email_log for select to authenticated using ((select private.is_dict()));

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------
create function private.setting_text(p_key text, p_default text)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select value #>> '{}' from public.settings where key = p_key), p_default);
$$;

-- Turns recipient keys into addresses for one ticket. Unknown/empty addresses are reported in "missing".
create function private.resolve_recipients(p_keys text[], p_ticket_id uuid, out emails text[], out missing text[])
language plpgsql stable security definer set search_path = '' as $$
declare
  k        text;
  v_t      public.tickets;
  v_p      public.providers;
  v_site   public.sites;
  v_addr   text;
  v_list   text[];
begin
  emails := '{}';
  missing := '{}';
  select * into v_t from public.tickets where id = p_ticket_id;
  select * into v_p from public.providers where id = v_t.provider_id;
  select * into v_site from public.sites where id = v_t.site_id;

  foreach k in array coalesce(p_keys, '{}') loop
    v_addr := null;
    v_list := null;
    case k
      when 'provider_noc' then v_addr := v_p.noc_email;
      when 'provider_account_manager' then v_addr := v_p.account_manager_email;
      when 'provider_management' then v_addr := v_p.management_email;
      when 'assigned_engineer' then
        select email into v_addr from public.profiles where id = v_t.assigned_engineer_id and active;
      when 'provincial_engineer' then
        select value ->> v_site.province into v_addr from public.settings where key = 'provincial_engineer_emails';
      when 'tod_chief' then v_addr := private.setting_text('tod_chief_email', '');
      when 'dict_admin' then
        select coalesce(array_agg(email order by email), '{}') into v_list
        from public.profiles where role = 'dict_admin' and active;
      else null;
    end case;

    if v_list is not null and array_length(v_list, 1) > 0 then
      emails := emails || v_list;
    elsif nullif(btrim(coalesce(v_addr, '')), '') is not null then
      emails := emails || lower(btrim(v_addr));
    else
      missing := missing || k;
    end if;
  end loop;

  -- de-duplicate, keep order
  select coalesce(array_agg(e order by first_pos), '{}') into emails
  from (select e, min(ord) as first_pos from unnest(emails) with ordinality as u(e, ord) group by e) d;
end;
$$;

create function private.fmt_duration(p_seconds numeric)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_seconds >= 86400 then format('%s d %s h %s m', floor(p_seconds / 86400), floor(mod(p_seconds, 86400) / 3600), floor(mod(p_seconds, 3600) / 60))
    when p_seconds >= 3600  then format('%s h %s m', floor(p_seconds / 3600), floor(mod(p_seconds, 3600) / 60))
    else format('%s m', floor(greatest(p_seconds, 0) / 60))
  end;
$$;

create function private.fmt_manila(p_ts timestamptz)
returns text language sql immutable set search_path = '' as $$
  select case when p_ts is null then '—'
              else to_char(p_ts at time zone 'Asia/Manila', 'Mon DD, YYYY HH24:MI') || ' (Manila)' end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The trigger: one email per emailable event
-- ---------------------------------------------------------------------------
create function private.queue_ticket_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  e            public.ticket_events := new;
  v_t          public.tickets;
  v_site       public.sites;
  v_p          public.providers;
  v_req        public.closure_requests;
  v_l1         public.sla_levels;
  v_to_keys    text[];
  v_cc_keys    text[];
  v_to         record;
  v_cc         record;
  v_as_of      timestamptz := coalesce((new.metadata ->> 'as_of')::timestamptz, now());
  v_kind       text := new.metadata ->> 'kind';
  v_short      text;
  v_headline   text;
  v_extra      text := '';
  v_subject    text;
  v_body       text;
  v_mode       text := private.setting_text('email_mode', 'log');
  v_test       text := btrim(private.setting_text('email_test_address', ''));
  v_base       text := rtrim(private.setting_text('app_base_url', 'http://localhost:3000'), '/');
  v_final_to   text[];
  v_final_cc   text[];
  v_status     text;
  v_error      text;
  v_id         uuid;
begin
  select * into v_t from public.tickets where id = e.ticket_id;
  if not found then return new; end if;
  select * into v_site from public.sites where id = v_t.site_id;
  select * into v_p from public.providers where id = v_t.provider_id;

  case e.event_type
    when 'created' then
      select * into v_l1 from public.sla_levels where level = 1;
      v_to_keys := coalesce(v_l1.to_recipients, array['provider_noc']);
      v_cc_keys := coalesce(v_l1.cc_recipients, array['assigned_engineer']);
      v_short := 'Site down: ticket opened';
      v_headline := 'A Free Wi-Fi site is down. A ticket was opened for your action.';
      if v_t.description is not null then v_extra := E'\nReported issue: ' || v_t.description; end if;
    when 'followup_sent' then
      v_to_keys := array(select jsonb_array_elements_text(coalesce(e.metadata -> 'to', '[]')));
      v_cc_keys := array(select jsonb_array_elements_text(coalesce(e.metadata -> 'cc', '[]')));
      if v_kind = 'ack_reminder' then
        v_short := 'Not yet acknowledged';
        v_headline := 'Reminder: this ticket has not been acknowledged yet. Please acknowledge it and post an update.';
      else
        v_short := format('Follow-up L%s', coalesce(e.metadata ->> 'level', v_t.current_level::text));
        v_headline := 'Follow-up: the site is still down. Please post an update on the ticket.';
      end if;
    when 'escalated' then
      v_to_keys := array(select jsonb_array_elements_text(coalesce(e.metadata -> 'to', '[]')));
      v_cc_keys := array(select jsonb_array_elements_text(coalesce(e.metadata -> 'cc', '[]')));
      v_short := format('Escalated to L%s', e.metadata ->> 'to_level');
      v_headline := format('This ticket was escalated to L%s. The site has been down for %s.',
                           e.metadata ->> 'to_level', private.fmt_duration(extract(epoch from v_as_of - v_t.down_since)));
    when 'closure_requested' then
      v_to_keys := array['assigned_engineer'];
      v_cc_keys := '{}';
      if v_t.assigned_engineer_id is null then v_to_keys := array['dict_admin']; end if;
      select * into v_req from public.closure_requests where id = (e.metadata ->> 'closure_request_id')::uuid;
      v_short := 'Closure request: please verify';
      v_headline := 'The provider reports the site restored and submitted a closure request (incident report). Please review it.';
      if found then
        v_extra := E'\nRestored at (as reported): ' || private.fmt_manila(v_req.restored_at)
                || E'\nProblem found: ' || v_req.problem_found
                || E'\nBeneficiary: ' || v_req.beneficiary_name || ' (' || v_req.beneficiary_position || ')';
      end if;
    when 'closure_approved' then
      v_to_keys := array['provider_noc'];
      v_cc_keys := array['assigned_engineer'];
      v_short := 'Closure approved: ticket closed';
      v_headline := 'DICT verified the restoration and closed the ticket.';
      v_extra := E'\nRestored at: ' || private.fmt_manila(v_t.restored_at)
              || E'\nDowntime: ' || private.fmt_duration(coalesce(v_t.downtime_minutes, 0) * 60) || ' (before approved exclusions)';
    when 'closure_rejected' then
      v_to_keys := array['provider_noc'];
      v_cc_keys := array['assigned_engineer'];
      v_short := 'Closure rejected';
      v_headline := 'DICT rejected the closure request. The site is considered still down and the clock keeps running.';
      v_extra := E'\nReason: ' || coalesce(e.remarks, '—');
    when 'verification_overdue' then
      v_to_keys := array(select jsonb_array_elements_text(coalesce(e.metadata -> 'to', '[]')));
      v_cc_keys := array(select jsonb_array_elements_text(coalesce(e.metadata -> 'cc', '[]')));
      v_short := 'Verification overdue';
      v_headline := 'A closure request is still waiting for DICT verification. Please review it.';
    else
      return new;
  end case;

  select * into v_to from private.resolve_recipients(v_to_keys, v_t.id);
  select * into v_cc from private.resolve_recipients(v_cc_keys, v_t.id);

  v_subject := format('[%s] %s: %s', v_t.ticket_no, v_short, v_site.site_name);
  v_body := concat_ws(E'\n',
    'DICT Region III · Free Public Internet Access Program',
    'Down-Site Ticketing System',
    '',
    v_headline,
    '',
    'Ticket:        ' || v_t.ticket_no,
    'Site:          ' || v_site.site_code || ' · ' || v_site.site_name,
    'Location:      ' || concat_ws(', ', nullif(v_site.barangay, ''), v_site.municipality, v_site.province),
    'Provider:      ' || coalesce(v_p.name, '—'),
    'Down since:    ' || private.fmt_manila(v_t.down_since),
    'Elapsed:       ' || private.fmt_duration(extract(epoch from coalesce(v_t.restored_at, v_as_of) - v_t.down_since)),
    'Current level: L' || v_t.current_level,
    'Status:        ' || initcap(replace(v_t.status, '_', ' ')) || v_extra,
    '',
    'Open the ticket: ' || v_base || '/tickets/' || v_t.id,
    '',
    'This is an automatic message from the DICT R3 Down-Site Ticketing System. Please do not reply.'
  );

  if v_mode = 'redirect' then
    if v_test = '' then
      v_final_to := '{}'; v_final_cc := '{}';
      v_status := 'skipped'; v_error := 'Redirect mode but no test address is set.';
    else
      v_final_to := array[lower(v_test)]; v_final_cc := '{}';
      v_status := 'queued';
    end if;
  else
    v_final_to := v_to.emails; v_final_cc := v_cc.emails;
    v_status := case when v_mode = 'live' then 'queued' else 'logged' end;
    if coalesce(array_length(v_to.emails, 1), 0) = 0 then
      v_status := 'skipped';
      v_error := 'No address configured for: ' || array_to_string(v_to.missing, ', ');
    end if;
  end if;
  if v_mode not in ('log', 'redirect', 'live') then v_mode := 'log'; v_status := 'logged'; end if;

  insert into public.email_log (ticket_id, event_id, event, to_addresses, cc_addresses, intended_to, intended_cc,
                                missing_recipients, subject, body, mode, status, error)
  values (v_t.id, e.id, coalesce(v_kind, e.event_type), v_final_to, v_final_cc, v_to.emails, v_cc.emails,
          v_to.missing || v_cc.missing, v_subject, v_body, v_mode, v_status, v_error)
  returning id into v_id;

  insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
  values (v_t.id, null, 'email', v_t.status, v_t.status,
          format('%s: "%s"', case v_status when 'logged' then 'Email recorded (log mode, not sent)'
                                           when 'queued' then 'Email queued'
                                           when 'skipped' then 'Email not sent'
                                           else 'Email ' || v_status end, v_subject),
          jsonb_build_object('actor_label', 'Email module', 'email_log_id', v_id, 'status', v_status, 'mode', v_mode,
                             'to_addresses', v_final_to, 'cc_addresses', v_final_cc, 'missing', v_to.missing || v_cc.missing,
                             'error', v_error));
  return new;
end;
$$;

create trigger ticket_events_queue_email
  after insert on public.ticket_events
  for each row
  when (new.event_type in ('created', 'followup_sent', 'escalated', 'closure_requested',
                           'closure_approved', 'closure_rejected', 'verification_overdue'))
  execute function private.queue_ticket_email();

revoke execute on function private.queue_ticket_email(), private.resolve_recipients(text[], uuid),
  private.setting_text(text, text), private.fmt_duration(numeric), private.fmt_manila(timestamptz)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Sender support (secret key only): claim queued rows, record the result.
-- ---------------------------------------------------------------------------
create function public.claim_queued_emails(p_limit integer, p_modes text[])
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
    order by created_at
    limit greatest(1, least(p_limit, 50))
    for update skip locked
  )
  returning l.*;
$$;

create function public.mark_email_result(p_id uuid, p_ok boolean, p_error text default null, p_message_id text default null)
returns public.email_log
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.email_log;
  v_t   public.tickets;
begin
  update public.email_log
  set status = case when p_ok then 'sent' when attempts >= 3 then 'failed' else 'queued' end,
      sent_at = case when p_ok then now() else sent_at end,
      error = case when p_ok then null else left(p_error, 1000) end,
      provider_message_id = coalesce(p_message_id, provider_message_id)
  where id = p_id and status = 'sending'
  returning * into v_row;
  if not found then return null; end if;

  -- Record final results in the ticket timeline (a retry in between is not logged).
  if v_row.status in ('sent', 'failed') and v_row.ticket_id is not null then
    select * into v_t from public.tickets where id = v_row.ticket_id;
    insert into public.ticket_events (ticket_id, actor_id, event_type, from_status, to_status, remarks, metadata)
    values (v_row.ticket_id, null, 'email', v_t.status, v_t.status,
            case when v_row.status = 'sent' then format('Email sent (%s): "%s"', v_row.mode, v_row.subject)
                 else format('Email FAILED after %s attempts: "%s" (%s)', v_row.attempts, v_row.subject, v_row.error) end,
            jsonb_build_object('actor_label', 'Email module', 'email_log_id', v_row.id, 'status', v_row.status,
                               'mode', v_row.mode, 'to_addresses', v_row.to_addresses, 'cc_addresses', v_row.cc_addresses));
  end if;
  return v_row;
end;
$$;

-- Admin: put a failed email back in the queue.
create function public.retry_email(p_id uuid)
returns public.email_log
language plpgsql
security definer
set search_path = ''
as $$
declare v_row public.email_log;
begin
  if coalesce((select private.app_role()), '') <> 'dict_admin' then
    raise exception 'Only the DICT admin can retry emails.' using errcode = '42501';
  end if;
  update public.email_log set status = 'queued', attempts = 0, error = null
  where id = p_id and status = 'failed' returning * into v_row;
  if not found then raise exception 'Only failed emails can be retried.'; end if;
  return v_row;
end;
$$;

revoke execute on function public.claim_queued_emails(integer, text[]), public.mark_email_result(uuid, boolean, text, text)
  from public, anon, authenticated;
grant execute on function public.claim_queued_emails(integer, text[]), public.mark_email_result(uuid, boolean, text, text)
  to service_role;
revoke execute on function public.retry_email(uuid) from public, anon;
grant execute on function public.retry_email(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. update_setting: also accept the email settings
-- ---------------------------------------------------------------------------
create or replace function public.update_setting(p_key text, p_value jsonb)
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
  elsif p_key in ('tod_chief_email', 'email_test_address') then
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
  elsif p_key = 'email_mode' then
    if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') not in ('log', 'redirect', 'live') then
      raise exception 'Email mode must be log, redirect or live.';
    end if;
    if (p_value #>> '{}') = 'redirect' and private.setting_text('email_test_address', '') = '' then
      raise exception 'Set the test address before switching to redirect mode.';
    end if;
  elsif p_key = 'app_base_url' then
    if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^https?://[^\s]+$' then
      raise exception 'Enter the app address, e.g. https://tickets.example.gov.ph';
    end if;
  else
    raise exception 'Unknown setting %.', p_key;
  end if;

  update public.settings set value = p_value, updated_at = now(), updated_by = v_actor.actor_id
    where key = p_key returning * into v_row;
  return v_row;
end;
$$;
