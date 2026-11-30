-- Phase 8: every 5 minutes, if any email is queued, ask the live app to send it.
-- The app address comes from Settings (app_base_url); the shared secret (same value as
-- CRON_SECRET in Vercel) is stored in Supabase Vault under the name 'cron_secret'.
-- If the secret is not in the Vault (e.g. the test project), nothing is called.
create extension if not exists pg_net;

create function private.call_email_dispatch()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_base   text;
begin
  if not exists (select 1 from public.email_log where status = 'queued') then
    return;
  end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret';
  v_base := rtrim(private.setting_text('app_base_url', ''), '/');
  if v_secret is null or v_base !~ '^https://' then
    return;
  end if;
  perform net.http_post(
    url := v_base || '/api/email/dispatch',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;
revoke execute on function private.call_email_dispatch() from public, anon, authenticated;

select cron.schedule('send-queued-emails', '*/5 * * * *', $cron$select private.call_email_dispatch()$cron$);
