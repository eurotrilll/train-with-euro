-- Train With Euro · mobility check (every 8 weeks) + range and mobility levels
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.
--
-- Five simple tests (knee to wall, toe touch, deep squat, sit to stand, arms up the wall).
-- Results are a small JSON object: { "ankle.L": 9.5, "ankle.R": 8, "toeTouch": 2, ... } (lengths in cm).
-- "Full range on every rep?" and mobility levels live inside sessions and workouts, so they need nothing here.

create table if not exists public.mobility_checks (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  date date not null,
  results jsonb not null default '{}'::jsonb,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists mobility_checks_client on public.mobility_checks (client_id, date desc);

alter table public.mobility_checks enable row level security;

-- Clients see and file their own (and can fix today's); the coach sees and edits everyone's.
drop policy if exists p_mobility_read on public.mobility_checks;
create policy p_mobility_read on public.mobility_checks for select using (client_id = auth.uid() or public.is_coach());
drop policy if exists p_mobility_insert on public.mobility_checks;
create policy p_mobility_insert on public.mobility_checks for insert with check (client_id = auth.uid() or public.is_coach());
drop policy if exists p_mobility_update on public.mobility_checks;
create policy p_mobility_update on public.mobility_checks for update using (client_id = auth.uid() or public.is_coach())
  with check (client_id = auth.uid() or public.is_coach());
drop policy if exists p_mobility_coach_del on public.mobility_checks;
create policy p_mobility_coach_del on public.mobility_checks for delete using (public.is_coach());
