-- Train With Euro · safety: tighter rules, deleting a client, crash reports
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.

-- 1. Profiles: people can change only their own name and intake answer (never their email or role).
--    The role was already protected by a trigger; this closes the rest at the column level.
revoke update on public.profiles from authenticated, anon;
grant update (name, intake, intake_at) on public.profiles to authenticated;

-- 2. Change log: a client's phone can add its own lines, but never ones that say they came from the coach.
drop policy if exists p_log_insert on public.change_log;
create policy p_log_insert on public.change_log for insert
  with check ((client_id = auth.uid() and by in ('client', 'engine')) or public.is_coach());

-- 3. Delete a client and everything they logged (the privacy policy's promise).
--    Removing the sign-in account removes the profile, and every table hangs off the profile
--    with "on delete cascade": settings, programs, workouts, sessions, check-ins, activities,
--    mobility checks, suggestions, change log, form checks and notification devices.
create or replace function public.delete_client(p_client uuid)
returns text
language plpgsql security definer set search_path = public, auth as $$
declare
  who text;
begin
  if not public.is_coach() then raise exception 'Only the coach can delete a client'; end if;
  select name into who from public.profiles where id = p_client and role = 'client';
  if not found then raise exception 'That client doesn''t exist (or isn''t a client)'; end if;
  delete from auth.users where id = p_client;
  return who;
end $$;
revoke all on function public.delete_client(uuid) from public, anon;
grant execute on function public.delete_client(uuid) to authenticated;

-- Signed-in only: Supabase lets the signed-out role call new functions by default, so say so explicitly.
-- (They already did nothing without a sign-in; this makes it a hard no.)
revoke execute on function public.claim_invite(text) from anon;
revoke execute on function public.save_push_subscription(text, text, text, text) from anon;

-- 4. Crash reports: when something breaks on someone's phone, it lands here for the coach.
create table if not exists public.app_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade default auth.uid(),
  at timestamptz not null default now(),
  message text not null check (length(message) <= 500),
  stack text check (length(stack) <= 4000),
  page text check (length(page) <= 300),
  device text check (length(device) <= 300),
  version text check (length(version) <= 40)
);
create index if not exists app_errors_at on public.app_errors (at desc);

alter table public.app_errors enable row level security;
drop policy if exists p_errors_insert on public.app_errors;
create policy p_errors_insert on public.app_errors for insert with check (user_id = auth.uid());
drop policy if exists p_errors_coach on public.app_errors;
create policy p_errors_coach on public.app_errors for select using (public.is_coach());
drop policy if exists p_errors_coach_del on public.app_errors;
create policy p_errors_coach_del on public.app_errors for delete using (public.is_coach());
