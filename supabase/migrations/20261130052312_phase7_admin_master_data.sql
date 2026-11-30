-- Phase 7: the DICT admin maintains providers, contracts and sites from the app.
-- Insert and update only; nothing is deleted (tickets refer to them): use "active" instead.
grant insert, update on public.providers, public.contracts, public.sites to authenticated;

create policy "providers: admin can add"    on public.providers for insert to authenticated with check ((select private.app_role()) = 'dict_admin');
create policy "providers: admin can edit"   on public.providers for update to authenticated using ((select private.app_role()) = 'dict_admin') with check ((select private.app_role()) = 'dict_admin');
create policy "contracts: admin can add"    on public.contracts for insert to authenticated with check ((select private.app_role()) = 'dict_admin');
create policy "contracts: admin can edit"   on public.contracts for update to authenticated using ((select private.app_role()) = 'dict_admin') with check ((select private.app_role()) = 'dict_admin');
create policy "sites: admin can add"        on public.sites for insert to authenticated with check ((select private.app_role()) = 'dict_admin');
create policy "sites: admin can edit"       on public.sites for update to authenticated using ((select private.app_role()) = 'dict_admin') with check ((select private.app_role()) = 'dict_admin');

-- Basic data quality
alter table public.providers add constraint providers_name_not_blank check (btrim(name) <> '');
alter table public.providers add constraint providers_code_format check (short_code ~ '^[A-Z0-9][A-Z0-9_-]{0,15}$');
alter table public.contracts add constraint contracts_name_not_blank check (btrim(name) <> '');
alter table public.sites add constraint sites_code_not_blank check (btrim(site_code) <> '');
alter table public.sites add constraint sites_name_not_blank check (btrim(site_name) <> '');

-- A site's contract must belong to the site's provider.
create function private.check_site_contract_provider()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.contract_id is not null and not exists (
    select 1 from public.contracts c where c.id = new.contract_id and c.provider_id = new.provider_id
  ) then
    raise exception 'Site %: the contract belongs to a different provider.', new.site_code;
  end if;
  return new;
end;
$$;
create trigger sites_contract_provider_check
  before insert or update of contract_id, provider_id on public.sites
  for each row execute function private.check_site_contract_provider();

create index if not exists sites_site_name_idx on public.sites (lower(site_name));
