-- Lets the database call one of our functions. The project address must be changed for another project.
create or replace function private.call_function(fn text, body jsonb) returns bigint language sql security definer set search_path = '' as $$
  select net.http_post('https://mdqvswpdfjjnisgbrsam.supabase.co/functions/v1/' || fn, body, '{}'::jsonb, jsonb_build_object('content-type','application/json','x-run-token',(select token from private.run_tokens where name='internal')), 60000) $$;
revoke all on function private.call_function(text, jsonb) from public, anon, authenticated;
