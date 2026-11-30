-- Data fix: the first masterlist import mapped the columns one place off:
--   province held the site type, municipality held the province, site_type held the municipality.
-- Put them back, only on rows that show exactly that pattern (safe to run on any database).
update public.sites
set province     = municipality,
    municipality = site_type,
    site_type    = province
where province not in ('Aurora', 'Bataan', 'Bulacan', 'Nueva Ecija', 'Pampanga', 'Tarlac', 'Zambales')
  and municipality in ('Aurora', 'Bataan', 'Bulacan', 'Nueva Ecija', 'Pampanga', 'Tarlac', 'Zambales')
  and site_type is not null
  and site_type <> '';
