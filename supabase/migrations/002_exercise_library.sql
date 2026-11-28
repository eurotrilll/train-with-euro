-- Train With Euro · exercise library
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Safe to run more than once.

create table if not exists public.exercises (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- Muscles doing most of the work (shown red on the muscle map)
  primary_muscles text[] not null default '{}',
  -- Muscles helping or holding position (shown light red)
  secondary_muscles text[] not null default '{}',
  equipment text not null default 'other',
  -- Plain-language cues, one per line
  cues text not null default '',
  -- Uploaded demo video (stored in Cloudflare R2, served from /api/videos/<video_key>)
  video_key text,
  -- Or a YouTube link instead of an upload
  youtube_url text,
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists exercises_name_unique on public.exercises (lower(name));

alter table public.exercises enable row level security;

-- Everyone signed in can see the library (clients need it for demos); only the coach edits it.
drop policy if exists p_exercises_read on public.exercises;
create policy p_exercises_read on public.exercises for select using (auth.uid() is not null);

drop policy if exists p_exercises_write on public.exercises;
create policy p_exercises_write on public.exercises for all using (public.is_coach()) with check (public.is_coach());
