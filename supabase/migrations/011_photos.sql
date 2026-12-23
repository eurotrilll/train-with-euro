-- Train With Euro · progress photos (front, side, back, every 4 weeks)
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.
--
-- Coach only: clients and signed-out visitors can't see that these exist. The pictures themselves are in the
-- private part of the R2 bucket (worker/photos.ts); these tables hold the names, dates, notes and file keys.
-- Folders stand on their own (most clients still train in Relay, so they have no account here).

create table if not exists public.photo_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  due date,                                -- when the first set is due; after that it's 4 weeks from the last set
  post text not null default '' check (post in ('', 'no', 'noface', 'yes')),  -- OK to post?
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.photo_sets (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.photo_clients(id) on delete cascade,
  date date not null,
  note text not null default '',
  front text,
  side text,
  back text,
  created_at timestamptz not null default now(),
  unique (client_id, date)
);

alter table public.photo_clients enable row level security;
alter table public.photo_sets enable row level security;
drop policy if exists p_photo_clients_coach on public.photo_clients;
create policy p_photo_clients_coach on public.photo_clients for all using (public.is_coach()) with check (public.is_coach());
drop policy if exists p_photo_sets_coach on public.photo_sets;
create policy p_photo_sets_coach on public.photo_sets for all using (public.is_coach()) with check (public.is_coach());
revoke all on public.photo_clients, public.photo_sets from anon;
