-- Phase 4: service credit bands (SPEC 3A). Defaults below; dict_admin edits them later (settings screen).
create table public.service_credit_bands (
  id                  uuid primary key default gen_random_uuid(),
  downtime_from_min   integer not null check (downtime_from_min >= 0) unique,
  downtime_to_min     integer check (downtime_to_min is null or downtime_to_min >= downtime_from_min),
  availability_label  text not null,
  credit_percent      numeric(5,2) not null check (credit_percent between 0 and 100),
  extension_days      integer not null check (extension_days >= 0),
  updated_at          timestamptz not null default now()
);

insert into public.service_credit_bands (downtime_from_min, downtime_to_min, availability_label, credit_percent, extension_days) values
  (0,     2160,  '95 – 100%',   0,   0),
  (2161,  4320,  '90 – 94.99%', 20,  6),
  (4321,  8640,  '80 – 89.99%', 40,  12),
  (8641,  12960, '70 – 79.99%', 60,  18),
  (12961, 21600, '50 – 69.99%', 80,  24),
  (21601, null,  '< 50%',       100, 30);

-- Everyone signed in may read the bands (providers need them to understand their report).
alter table public.service_credit_bands enable row level security;
revoke all on public.service_credit_bands from anon, authenticated;
grant select on public.service_credit_bands to authenticated;
grant select, insert, update, delete on public.service_credit_bands to service_role;
create policy "service_credit_bands: readable by signed-in users"
  on public.service_credit_bands for select to authenticated using (true);
