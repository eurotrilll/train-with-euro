-- Train With Euro · intake form status (the form itself lives in Jotform)
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.
-- The client says whether they've filled out the intake form; the coach matches it in Jotform.
alter table public.profiles add column if not exists intake text check (intake in ('done', 'later'));
alter table public.profiles add column if not exists intake_at timestamptz;
