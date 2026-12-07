-- Run in the Supabase SQL editor BEFORE deploying the matching application changes.
-- No orders, balances, users, or payment records are changed/deleted.
begin;

-- These RPCs are server-only. SECURITY DEFINER must not be callable through
-- the public Supabase API, even by a signed-in browser user.
do $$
declare fn record;
begin
  for fn in
    select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'mcafee_rate_limit', 'shared_rate_limit',
      'mcafee_log_call', 'log_processor_call',
      'mcafee_mark_called', 'mark_processor_called'
    )
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn.signature);
    execute format('grant execute on function %s to service_role', fn.signature);
    execute format('alter function %s set search_path = public, pg_temp', fn.signature);
  end loop;
end $$;

-- All access to these internal tables goes through authenticated server routes.
-- service_role bypasses RLS; browser roles must have neither grants nor policies.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'square_payment_links', 'api_rate_limits', 'staff_local_users', 'staff_local_sessions'
  ] loop
    if to_regclass(format('public.%I', table_name)) is not null then
      execute format('alter table public.%I enable row level security', table_name);
      execute format('revoke all on table public.%I from public, anon, authenticated', table_name);
      execute format('grant all on table public.%I to service_role', table_name);
    end if;
  end loop;
end $$;

commit;

-- Verification: anonymous_execute / browser_execute should both be false,
-- and server_execute should be true for every returned function.
select p.oid::regprocedure as function_name,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anonymous_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as browser_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as server_execute
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in (
  'mcafee_rate_limit', 'shared_rate_limit', 'mcafee_log_call', 'log_processor_call',
  'mcafee_mark_called', 'mark_processor_called'
);

-- RLS should be true, browser table privileges false, server privileges true.
select c.relname, c.relrowsecurity as rls_enabled,
  has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as anonymous_access,
  has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as browser_access,
  has_table_privilege('service_role', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as server_access
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in (
  'square_payment_links', 'api_rate_limits', 'staff_local_users', 'staff_local_sessions'
);
