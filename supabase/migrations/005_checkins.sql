-- Train With Euro · weekly check-ins
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.

create table if not exists public.checkins (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  week_of date not null,                       -- the check-in day it belongs to (e.g. that week's Sunday)
  answers jsonb not null default '{}'::jsonb,  -- weight, sleep, energy, stress, recovery, nutrition, wins, hard, note
  status text not null default 'new' check (status in ('new','reviewed')),
  coach_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (client_id, week_of)
);
create index if not exists checkins_status on public.checkins (status, week_of);

alter table public.checkins enable row level security;

-- Clients see their own and can file this week's; the coach sees and reviews everyone's.
drop policy if exists p_checkins_read on public.checkins;
create policy p_checkins_read on public.checkins for select using (client_id = auth.uid() or public.is_coach());
drop policy if exists p_checkins_insert on public.checkins;
create policy p_checkins_insert on public.checkins for insert
  with check ((client_id = auth.uid() and status = 'new' and coach_note is null) or public.is_coach());
drop policy if exists p_checkins_coach on public.checkins;
create policy p_checkins_coach on public.checkins for update using (public.is_coach()) with check (public.is_coach());
drop policy if exists p_checkins_coach_del on public.checkins;
create policy p_checkins_coach_del on public.checkins for delete using (public.is_coach());
