-- Rename the app in ticket emails (Joshua, 2026-11-30): "Down-Site Ticketing" -> "NOC Monitoring Ticketing".
-- Rewrites only those two text lines inside the current private.queue_ticket_email(); nothing else changes.
do $$
declare
  d text := pg_get_functiondef('private.queue_ticket_email()'::regprocedure);
begin
  d := replace(d, 'DICT R3 Down-Site Ticketing System', 'DICT Region 3 - NOC Monitoring Ticketing System');
  d := replace(d, '''Down-Site Ticketing System''', '''NOC Monitoring Ticketing System''');
  if position('Down-Site' in d) > 0 then
    raise exception 'old name still present after rename';
  end if;
  execute d;
end
$$;
