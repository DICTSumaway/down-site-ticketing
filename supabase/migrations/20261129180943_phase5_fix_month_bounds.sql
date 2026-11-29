-- Fix: month bounds must be computed on the Manila calendar. Adding "1 month" to a timestamptz
-- uses the session time zone (UTC), which ended October on Oct 31 00:00 Manila instead of Nov 1.
create or replace function public.site_month_downtime(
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
    select (make_date(p_year, p_month, 1)::timestamp) at time zone 'Asia/Manila' as m_start,
           ((make_date(p_year, p_month, 1) + interval '1 month')::timestamp) at time zone 'Asia/Manila' as m_end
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
