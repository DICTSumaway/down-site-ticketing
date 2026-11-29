-- Supabase created public.rls_auto_enable() for the "Enable RLS on new tables automatically"
-- project option. It is SECURITY DEFINER and was callable through the public API.
-- Only the database itself needs to run it (as an event trigger), so remove API access.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
