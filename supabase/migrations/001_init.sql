-- Train With Euro · database
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Change the coach email below if Euro signs in with a different address.

create extension if not exists pgcrypto;

-- ---------- people ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  name text not null default '',
  role text not null default 'client' check (role in ('coach','client')),
  created_at timestamptz not null default now()
);

create or replace function public.is_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'coach');
$$;

-- New sign-ups get a profile. The coach email becomes the coach.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    case when lower(new.email) = 'eurotrilll@gmail.com' then 'coach' else 'client' end
  ) on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- coaching data ----------
create table if not exists public.client_settings (
  client_id uuid primary key references public.profiles(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  start_date date not null,
  weeks int not null default 4,
  created_at timestamptz not null default now()
);

create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  week int not null,
  day int not null check (day between 1 and 7),
  title text not null,
  minutes int not null default 60,
  note text,
  blocks jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists workouts_client on public.workouts(client_id, week, day);

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  workout_id uuid not null references public.workouts(id) on delete cascade,
  date date not null,
  data jsonb not null default '{}'::jsonb,
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (client_id, workout_id)
);

create table if not exists public.suggestions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null,
  summary text not null,
  reason text not null default '',
  patches jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  auto_applied boolean not null default false,
  decided_at timestamptz
);
create index if not exists suggestions_status on public.suggestions(status, created_at);

create table if not exists public.change_log (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now(),
  by text not null check (by in ('coach','engine','client')),
  text text not null
);

create table if not exists public.form_checks (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid,
  rx_id text,
  exercise text not null,
  frames jsonb not null default '[]'::jsonb,
  note text not null default '',
  status text not null default 'new' check (status in ('new','reviewed')),
  coach_note text,
  created_at timestamptz not null default now()
);

-- ---------- security: clients see only their own data, the coach sees everything ----------
alter table public.profiles        enable row level security;
alter table public.client_settings enable row level security;
alter table public.programs        enable row level security;
alter table public.workouts        enable row level security;
alter table public.sessions        enable row level security;
alter table public.suggestions     enable row level security;
alter table public.change_log      enable row level security;
alter table public.form_checks     enable row level security;

-- profiles
drop policy if exists p_profiles_read on public.profiles;
create policy p_profiles_read on public.profiles for select using (id = auth.uid() or public.is_coach());
drop policy if exists p_profiles_update_self on public.profiles;
create policy p_profiles_update_self on public.profiles for update using (id = auth.uid())
  with check (id = auth.uid());

-- only the coach can change anyone's role
create or replace function public.protect_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role and not public.is_coach() then
    raise exception 'Only the coach can change roles';
  end if;
  return new;
end $$;
drop trigger if exists protect_role on public.profiles;
create trigger protect_role before update on public.profiles
  for each row execute function public.protect_role();
drop policy if exists p_profiles_coach on public.profiles;
create policy p_profiles_coach on public.profiles for update using (public.is_coach());

-- settings, programs, workouts: client can read, coach can do everything
drop policy if exists p_settings_read on public.client_settings;
create policy p_settings_read on public.client_settings for select using (client_id = auth.uid() or public.is_coach());
drop policy if exists p_settings_coach on public.client_settings;
create policy p_settings_coach on public.client_settings for all using (public.is_coach()) with check (public.is_coach());

drop policy if exists p_programs_read on public.programs;
create policy p_programs_read on public.programs for select using (client_id = auth.uid() or public.is_coach());
drop policy if exists p_programs_coach on public.programs;
create policy p_programs_coach on public.programs for all using (public.is_coach()) with check (public.is_coach());

drop policy if exists p_workouts_read on public.workouts;
create policy p_workouts_read on public.workouts for select using (client_id = auth.uid() or public.is_coach());
drop policy if exists p_workouts_coach on public.workouts;
create policy p_workouts_coach on public.workouts for all using (public.is_coach()) with check (public.is_coach());

-- sessions: client writes their own, coach can read and fix
drop policy if exists p_sessions_own on public.sessions;
create policy p_sessions_own on public.sessions for all using (client_id = auth.uid() or public.is_coach())
  with check (client_id = auth.uid() or public.is_coach());

-- suggestions: client's device can file pending ones; only the coach decides
drop policy if exists p_sugg_read on public.suggestions;
create policy p_sugg_read on public.suggestions for select using (client_id = auth.uid() or public.is_coach());
drop policy if exists p_sugg_insert on public.suggestions;
create policy p_sugg_insert on public.suggestions for insert
  with check ((client_id = auth.uid() and status = 'pending') or public.is_coach());
drop policy if exists p_sugg_coach on public.suggestions;
create policy p_sugg_coach on public.suggestions for update using (public.is_coach()) with check (public.is_coach());
drop policy if exists p_sugg_coach_del on public.suggestions;
create policy p_sugg_coach_del on public.suggestions for delete using (public.is_coach());

-- change log: anyone can add their own lines, coach reads all
drop policy if exists p_log_read on public.change_log;
create policy p_log_read on public.change_log for select using (client_id = auth.uid() or public.is_coach());
drop policy if exists p_log_insert on public.change_log;
create policy p_log_insert on public.change_log for insert with check (client_id = auth.uid() or public.is_coach());

-- form checks
drop policy if exists p_fc_read on public.form_checks;
create policy p_fc_read on public.form_checks for select using (client_id = auth.uid() or public.is_coach());
drop policy if exists p_fc_insert on public.form_checks;
create policy p_fc_insert on public.form_checks for insert with check (client_id = auth.uid());
drop policy if exists p_fc_coach on public.form_checks;
create policy p_fc_coach on public.form_checks for update using (public.is_coach()) with check (public.is_coach());
