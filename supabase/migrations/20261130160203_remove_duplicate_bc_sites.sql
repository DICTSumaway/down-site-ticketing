-- Data fix (Joshua, 2026-12-01): the masterlist listed each access point of a site as its own "site"
-- (codes ending A / B / C) in four contracts. Keep the A site, remove the B and C copies.
-- Only rows that really have an A partner in the same contract are touched (safe on any database).
-- Tickets on a B/C copy are moved to its A site first (tickets are never deleted).
with dup as (
  select s.id as dup_id, a.id as keep_id
  from public.sites s
  join public.contracts c on c.id = s.contract_id
  join public.sites a on a.contract_id = s.contract_id
                     and a.site_code = left(s.site_code, length(s.site_code) - 1) || 'A'
  where c.name in ('PIALEOS RPS', 'PROVINET- Zambales', 'PROVINET- Pampanga', 'S&D Voucher')
    and s.site_code ~ '[BC]$'
)
update public.tickets t set site_id = dup.keep_id from dup where t.site_id = dup.dup_id;

delete from public.sites s
using public.contracts c
where c.id = s.contract_id
  and c.name in ('PIALEOS RPS', 'PROVINET- Zambales', 'PROVINET- Pampanga', 'S&D Voucher')
  and s.site_code ~ '[BC]$'
  and exists (select 1 from public.sites a
              where a.contract_id = s.contract_id
                and a.site_code = left(s.site_code, length(s.site_code) - 1) || 'A');

-- From now on the admin can delete a site from Admin -> Sites (only one with no tickets:
-- the tickets foreign key refuses the delete otherwise).
grant delete on public.sites to authenticated;
create policy "sites: admin can delete" on public.sites
  for delete to authenticated
  using ((select private.app_role()) = 'dict_admin');
