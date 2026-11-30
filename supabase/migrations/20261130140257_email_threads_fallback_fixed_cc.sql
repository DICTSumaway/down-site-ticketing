-- Ticket emails (Joshua, 2026-11-30), on top of "always CC admins + assigned engineer":
--  1. Fixed CC list: every ticket email also CCs the addresses in setting 'email_always_cc'
--     (seeded: joshua.sumaway@dict.gov.ph, freewifi.ro3@dict.gov.ph).
--  2. No provider address for that step (e.g. DICT FPIAP): instead of skipping, the email goes
--     To the DICT people (the CC list), with a note in the text.
--  3. One conversation per ticket: every email after the first uses the subject
--     "Re: <first email's subject>" and starts with what happened. The sender adds the
--     In-Reply-To / References headers (src/lib/email/dispatch.ts).
insert into public.settings (key, value, description) values
  ('email_always_cc', '["joshua.sumaway@dict.gov.ph", "freewifi.ro3@dict.gov.ph"]'::jsonb,
   'Addresses CC''d on every ticket email (in addition to all DICT admins and the assigned engineer).')
on conflict (key) do nothing;

create or replace function private.queue_ticket_email()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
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
  v_always     record;
  v_cc_emails  text[];
  v_to_emails  text[];
  v_fixed_cc   text[];
  v_first_subj text;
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

  -- always CC: the rule's own CC first, then all DICT admins, then the assigned engineer;
  -- lower-cased, no duplicates, nobody who is already in "To".
  select * into v_always from private.resolve_recipients(array['dict_admin', 'assigned_engineer'], v_t.id);
  select coalesce(array_agg(lower(btrim(x))), '{}') into v_fixed_cc
  from jsonb_array_elements_text(coalesce((select value from public.settings where key = 'email_always_cc'), '[]'::jsonb)) as j(x)
  where btrim(x) like '%@%';
  select coalesce(array_agg(x order by first_pos), '{}') into v_cc_emails
  from (select lower(x) as x, min(pos) as first_pos
        from unnest(v_cc.emails || v_always.emails || v_fixed_cc) with ordinality as u(x, pos)
        group by lower(x)) d
  where not (d.x = any (array(select lower(t) from unnest(v_to.emails) as t)));

  -- no provider address for this step: send it To the DICT people instead of skipping it
  v_to_emails := v_to.emails;
  if coalesce(array_length(v_to_emails, 1), 0) = 0 and coalesce(array_length(v_cc_emails, 1), 0) > 0 then
    v_to_emails := v_cc_emails;
    v_cc_emails := '{}';
    v_extra := v_extra || E'\nNote: no ' || coalesce(v_p.name, 'provider') || ' email address is set for this step ('
               || array_to_string(v_to.missing, ', ') || '), so this email went to DICT only.';
  end if;

  -- one conversation per ticket: every later email replies to the first one
  v_subject := format('[%s] %s: %s', v_t.ticket_no, v_short, v_site.site_name);
  if e.event_type <> 'created' then
    select l.subject into v_first_subj from public.email_log l
    where l.ticket_id = v_t.id and l.event = 'created' order by l.created_at limit 1;
    if v_first_subj is not null then v_subject := 'Re: ' || v_first_subj; end if;
  end if;

  v_body := concat_ws(E'\n',
    case when v_first_subj is not null then '>> ' || upper(v_short) || E'\n' end,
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
    v_final_to := v_to_emails; v_final_cc := v_cc_emails;
    v_status := case when v_mode = 'live' then 'queued' else 'logged' end;
    if coalesce(array_length(v_to_emails, 1), 0) = 0 then
      v_status := 'skipped';
      v_error := 'No address configured for: ' || array_to_string(v_to.missing, ', ');
    end if;
  end if;
  if v_mode not in ('log', 'redirect', 'live') then v_mode := 'log'; v_status := 'logged'; end if;

  insert into public.email_log (ticket_id, event_id, event, to_addresses, cc_addresses, intended_to, intended_cc,
                                missing_recipients, subject, body, mode, status, error)
  values (v_t.id, e.id, coalesce(v_kind, e.event_type), v_final_to, v_final_cc, v_to_emails, v_cc_emails,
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
$function$;
