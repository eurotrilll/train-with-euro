-- Train With Euro · client invites
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.
--
-- The coach creates an invite (name, optional email, tags/settings, optional program).
-- The client opens the invite link, signs in with their email, and claim_invite() sets them up:
-- their name, settings and program are copied in, and the invite is marked accepted.

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  email text,
  name text not null default '',
  settings jsonb not null default '{}'::jsonb,   -- merged into client_settings.data
  program jsonb,                                  -- { title, startDate, weeks, workouts: [...] } or null
  status text not null default 'pending' check (status in ('pending','accepted','cancelled')),
  created_at timestamptz not null default now(),
  accepted_by uuid references public.profiles(id) on delete set null,
  accepted_at timestamptz
);
create index if not exists invites_email on public.invites (lower(email)) where status = 'pending';

alter table public.invites enable row level security;
drop policy if exists p_invites_coach on public.invites;
create policy p_invites_coach on public.invites for all using (public.is_coach()) with check (public.is_coach());

-- What the join page shows before sign-in: only the name and email on a pending invite.
create or replace function public.invite_preview(p_code text)
returns table (name text, email text)
language sql stable security definer set search_path = public as $$
  select i.name, i.email from public.invites i
  where upper(i.code) = upper(trim(p_code)) and i.status = 'pending'
$$;

-- The join page records the email the client signs in with, so the invite still finds them
-- if they open the sign-in email on another device. Only fills an empty email.
create or replace function public.invite_set_email(p_code text, p_email text)
returns void
language sql security definer set search_path = public as $$
  update public.invites set email = lower(trim(p_email))
  where upper(code) = upper(trim(p_code)) and status = 'pending' and email is null
$$;

-- Called by the signed-in client: with the code from the link, or with no code to pick up a
-- pending invite sent to their email. Returns the invite name, or null if there was nothing to claim.
create or replace function public.claim_invite(p_code text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  inv public.invites;
  uemail text;
  prog_id uuid;
begin
  if auth.uid() is null then return null; end if;
  if exists (select 1 from public.profiles where id = auth.uid() and role = 'coach') then return null; end if;
  select email into uemail from auth.users where id = auth.uid();

  select * into inv from public.invites
  where status = 'pending' and (
    (p_code is not null and upper(code) = upper(trim(p_code)))
    or (p_code is null and email is not null and lower(email) = lower(uemail))
  )
  order by created_at desc limit 1
  for update;
  if not found then return null; end if;

  if inv.name <> '' then
    update public.profiles set name = inv.name where id = auth.uid();
  end if;

  insert into public.client_settings (client_id, data, updated_at)
  values (auth.uid(), inv.settings || jsonb_build_object('clientId', auth.uid()), now())
  on conflict (client_id) do update set data = public.client_settings.data || excluded.data, updated_at = now();

  if inv.program is not null and jsonb_typeof(inv.program->'workouts') = 'array' then
    insert into public.programs (client_id, title, start_date, weeks)
    values (auth.uid(), inv.program->>'title', (inv.program->>'startDate')::date, coalesce((inv.program->>'weeks')::int, 4))
    returning id into prog_id;
    insert into public.workouts (program_id, client_id, week, day, title, minutes, note, blocks)
    select prog_id, auth.uid(), (x->>'week')::int, (x->>'day')::int, coalesce(x->>'title', 'Workout'),
           coalesce(round((x->>'minutes')::numeric)::int, 60), x->>'note', coalesce(x->'blocks', '[]'::jsonb)
    from jsonb_array_elements(inv.program->'workouts') x;
  end if;

  update public.invites
  set status = 'accepted', accepted_by = auth.uid(), accepted_at = now(), email = coalesce(email, lower(uemail))
  where id = inv.id;

  insert into public.change_log (client_id, by, text)
  values (auth.uid(), 'client', 'Joined from invite ' || inv.code
    || case when inv.program is not null then ' · program ' || (inv.program->>'title') || ' starts ' || (inv.program->>'startDate') else '' end);

  return coalesce(nullif(inv.name, ''), 'ok');
end $$;

revoke all on function public.invite_preview(text) from public;
revoke all on function public.invite_set_email(text, text) from public;
revoke all on function public.claim_invite(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;
grant execute on function public.invite_set_email(text, text) to anon, authenticated;
grant execute on function public.claim_invite(text) to authenticated;
