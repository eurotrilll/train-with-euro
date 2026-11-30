-- Train With Euro · coaching sessions booked in Calendly (in person and virtual)
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.
--
-- Calendly tells the app's server (worker/calendly.ts) each time someone books, reschedules or cancels.
-- The server matches the person to a client by email and saves the booking here. After the session
-- the coach marks it attended or no-show, and attended sessions count toward the client's adherence.

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  invitee_uri text not null unique,        -- Calendly's id for this booking (one person, one time slot)
  event_uri text,
  client_id uuid references public.profiles(id) on delete cascade,  -- null until matched to a client
  email text not null,
  name text not null default '',
  event_name text not null default '',
  start_at timestamptz not null,
  end_at timestamptz not null,
  kind text not null default 'in_person' check (kind in ('in_person', 'virtual')),
  location text,                           -- the address, or "Zoom"
  join_url text,                           -- video link for virtual sessions
  status text not null default 'booked' check (status in ('booked', 'canceled', 'attended', 'no_show')),
  cancel_url text,
  reschedule_url text,
  timezone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bookings_client on public.bookings (client_id, start_at);
create index if not exists bookings_start on public.bookings (start_at);

alter table public.bookings enable row level security;
-- Clients see their own sessions; the coach sees all, marks attendance and links unmatched ones.
-- Bookings are only created by the server (with the service key), never from a browser.
drop policy if exists p_bookings_read on public.bookings;
create policy p_bookings_read on public.bookings for select using (client_id = auth.uid() or public.is_coach());
drop policy if exists p_bookings_coach on public.bookings;
create policy p_bookings_coach on public.bookings for update using (public.is_coach()) with check (public.is_coach());
drop policy if exists p_bookings_coach_del on public.bookings;
create policy p_bookings_coach_del on public.bookings for delete using (public.is_coach());

-- Settings everyone signed in can read (e.g. the Calendly booking links); only the coach changes them.
create table if not exists public.app_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.app_config enable row level security;
drop policy if exists p_config_read on public.app_config;
create policy p_config_read on public.app_config for select using (auth.uid() is not null);
drop policy if exists p_config_coach on public.app_config;
create policy p_config_coach on public.app_config for all using (public.is_coach()) with check (public.is_coach());

-- Server-only secrets (the Calendly token and webhook signing key). No policies: browsers can't read or
-- write this table at all, only the server with the service key.
create table if not exists public.private_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.private_config enable row level security;
revoke all on public.private_config from anon, authenticated;
