-- TEST DATA ONLY (Phase 1). All names are fake; all emails use example.com (never deliverable).
-- Safe to run more than once: existing rows are skipped.

insert into public.providers (name, short_code, noc_email, account_manager_email, management_email, phone)
values
  ('Alpha Telecom Test Inc.', 'ATT', 'noc@alpha-telecom.example.com', 'am@alpha-telecom.example.com',
   'mgmt@alpha-telecom.example.com', '0917-000-0001'),
  ('Bravo Netlink Test Corp.', 'BNT', 'noc@bravo-netlink.example.com', 'am@bravo-netlink.example.com',
   'mgmt@bravo-netlink.example.com', '0918-000-0002')
on conflict (short_code) do nothing;

insert into public.contracts (provider_id, name, program, restoration_sla_hours, start_date, end_date)
select p.id, c.name, c.program, c.sla, c.start_date::date, c.end_date::date
from (values
  ('ATT', 'TEST PIALEOS Lot 1 - Alpha', 'PIALEOS', 48, '2026-01-01', '2026-12-31'),
  ('BNT', 'TEST PICS Batch 2 - Bravo',  'PICS',    72, '2026-01-01', '2026-12-31')
) as c(short_code, name, program, sla, start_date, end_date)
join public.providers p on p.short_code = c.short_code
on conflict (name) do nothing;

insert into public.sites (site_code, site_name, province, municipality, barangay, site_type, contract_id, provider_id)
select s.site_code, s.site_name, s.province, s.municipality, s.barangay, s.site_type, c.id, c.provider_id
from (values
  ('TEST-R3-0001', 'TEST Baler Central School',          'Aurora',      'Baler',            'Poblacion',   'school', 'TEST PIALEOS Lot 1 - Alpha'),
  ('TEST-R3-0002', 'TEST Balanga City Public Market',    'Bataan',      'Balanga City',     'San Jose',    'market', 'TEST PIALEOS Lot 1 - Alpha'),
  ('TEST-R3-0003', 'TEST Malolos Municipal Hall',        'Bulacan',     'Malolos City',     'Guinhawa',    'LGU',    'TEST PIALEOS Lot 1 - Alpha'),
  ('TEST-R3-0004', 'TEST Cabanatuan RHU',                'Nueva Ecija', 'Cabanatuan City',  'Sangitan',    'RHU',    'TEST PIALEOS Lot 1 - Alpha'),
  ('TEST-R3-0005', 'TEST San Fernando National HS',      'Pampanga',    'San Fernando City','Dolores',     'school', 'TEST PIALEOS Lot 1 - Alpha'),
  ('TEST-R3-0006', 'TEST Tarlac City Plaza',             'Tarlac',      'Tarlac City',      'San Roque',   'LGU',    'TEST PICS Batch 2 - Bravo'),
  ('TEST-R3-0007', 'TEST Iba Provincial Capitol',        'Zambales',    'Iba',              'Palanginan',  'LGU',    'TEST PICS Batch 2 - Bravo'),
  ('TEST-R3-0008', 'TEST Olongapo Public Market',        'Zambales',    'Olongapo City',    'East Bajac-Bajac', 'market', 'TEST PICS Batch 2 - Bravo'),
  ('TEST-R3-0009', 'TEST Science City of Munoz ES',      'Nueva Ecija', 'Science City of Munoz', 'Poblacion East', 'school', 'TEST PICS Batch 2 - Bravo'),
  ('TEST-R3-0010', 'TEST Angeles City RHU 2',            'Pampanga',    'Angeles City',     'Balibago',    'RHU',    'TEST PICS Batch 2 - Bravo')
) as s(site_code, site_name, province, municipality, barangay, site_type, contract_name)
join public.contracts c on c.name = s.contract_name
on conflict (site_code) do nothing;
