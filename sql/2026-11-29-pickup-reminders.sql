-- Apply before deploying bulk pickup reminders. Safe to run again.
-- Reserve BEFORE contacting a provider. Uncertain sends stay reserved to prevent duplicates.
begin;
create table if not exists public.pickup_reminder_delivery (
  id uuid primary key default gen_random_uuid(),
  processor_id uuid not null references public.processors(id) on delete cascade,
  recipient_key text not null,
  reminder_day date not null,
  batch_id uuid not null,
  job_ids uuid[] not null,
  channel text not null check (channel in ('sms','email')),
  destination text not null,
  message text not null,
  state text not null check (state in ('sending','sent','failed','uncertain','skipped')),
  attempted_at timestamptz not null default now(),
  sent_at timestamptz,
  provider_id text,
  error text,
  unique(processor_id, recipient_key, reminder_day)
);
create index if not exists pickup_reminder_delivery_recent on public.pickup_reminder_delivery(processor_id, attempted_at desc);
alter table public.pickup_reminder_delivery enable row level security;
revoke all on public.pickup_reminder_delivery from public, anon, authenticated;
grant select, insert, update on public.pickup_reminder_delivery to service_role;
commit;
