-- Lets one of our functions call another. Only the server side can read this, never a browser.
create function public.internal_token() returns text language sql stable security definer set search_path = '' as $$ select token from private.run_tokens where name = 'internal' $$;
revoke execute on function public.internal_token() from public, anon, authenticated;
grant execute on function public.internal_token() to service_role;
