-- Train With Euro · activity outside the gym (pilates, climbing, swimming, boxing...)
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.

create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  date date not null,
  type text not null,
  minutes int not null check (minutes > 0 and minutes <= 1440),
  intensity int not null default 2 check (intensity between 1 and 3),  -- 1 easy · 2 moderate · 3 hard
  note text,
  created_at timestamptz not null default now()
);
create index if not exists activities_client_date on public.activities(client_id, date);

alter table public.activities enable row level security;

-- Clients log and edit their own; the coach sees and can fix everyone's.
drop policy if exists p_activities_own on public.activities;
create policy p_activities_own on public.activities for all
  using (client_id = auth.uid() or public.is_coach())
  with check (client_id = auth.uid() or public.is_coach());
