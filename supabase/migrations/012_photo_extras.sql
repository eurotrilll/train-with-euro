-- Train With Euro · progress photos: extra shots, and remembering which Relay client a folder is for
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.
-- The coach-only rules from 011_photos.sql already cover these.

alter table public.photo_sets add column if not exists extra jsonb not null default '[]'::jsonb;  -- [{ "key": "….jpg", "label": "Flexed" }]
alter table public.photo_clients add column if not exists relay_id text;  -- so a renamed folder isn't offered again
