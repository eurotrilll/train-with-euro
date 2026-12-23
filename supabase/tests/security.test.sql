-- Security test: client A, client B, the coach and a signed-out visitor each try what they should and shouldn't be able to do.
-- Run with: npm run test:db (needs a scratch Postgres in DATABASE_URL). Every line printed is PASS or FAIL.
\set QUIET on
set client_min_messages = notice;
-- people: A and B are clients, C is the coach
insert into auth.users (id, email) values
 ('aaaaaaaa-0000-0000-0000-00000000000a','a@x.com'), ('bbbbbbbb-0000-0000-0000-00000000000b','b@x.com'), ('cccccccc-0000-0000-0000-00000000000c','coach@x.com');
set session_replication_role = replica; update public.profiles set role='coach', name='Coach' where id='cccccccc-0000-0000-0000-00000000000c';
update public.profiles set name='Alice' where id='aaaaaaaa-0000-0000-0000-00000000000a'; update public.profiles set name='Bob' where id='bbbbbbbb-0000-0000-0000-00000000000b'; set session_replication_role = origin;

-- data for both clients in every table
do $$ declare c uuid; p uuid; w uuid; begin
  foreach c in array array['aaaaaaaa-0000-0000-0000-00000000000a','bbbbbbbb-0000-0000-0000-00000000000b']::uuid[] loop
    insert into client_settings(client_id, data) values (c, '{}');
    insert into programs(client_id, title, start_date) values (c, 'P', '2026-11-02') returning id into p;
    insert into workouts(program_id, client_id, week, day, title) values (p, c, 1, 1, 'W') returning id into w;
    insert into sessions(client_id, workout_id, date) values (c, w, '2026-11-02');
    insert into suggestions(client_id, kind, summary) values (c, 'load', 's');
    insert into change_log(client_id, by, text) values (c, 'client', 't');
    insert into form_checks(client_id, exercise) values (c, 'e');
    insert into activities(client_id, date, type, minutes, intensity) values (c, '2026-11-02', 'Yoga', 30, 1);
    insert into checkins(client_id, week_of) values (c, '2026-11-01');
    insert into mobility_checks(client_id, date) values (c, '2026-11-02');
    insert into push_subscriptions(user_id, endpoint, p256dh, auth) values (c, 'https://push/' || c, 'k', 'a');
    insert into app_errors(user_id, message) values (c, 'boom');
    insert into bookings(invitee_uri, client_id, email, start_at, end_at) values ('https://cal/' || c, c, 'x@x.com', now(), now() + interval '1 hour');
  end loop;
  insert into private_config(key, value) values ('calendly', '{"token":"secret-token"}');
  insert into app_config(key, value) values ('calendly', '{"inPersonUrl":"https://calendly.com/euro/in-person"}');
  insert into invites(code, name) values ('ABCD-EFGH', 'Carl');
  insert into photo_clients(id, name) values ('dddddddd-0000-0000-0000-00000000000d', 'Dana');
  insert into photo_sets(client_id, date, front) values ('dddddddd-0000-0000-0000-00000000000d', '2026-11-02', 'x.jpg');
  insert into exercises(name) values ('Squat');
end $$;

create or replace function public.t(label text, ok boolean) returns void language plpgsql as $$
begin raise notice '% %', case when ok then 'PASS' else 'FAIL' end, label; end $$;
create or replace function public.denied(label text, q text) returns void language plpgsql as $$
declare n bigint; begin
  execute q; get diagnostics n = row_count;
  raise notice '% % (%)', case when n = 0 then 'PASS' else 'FAIL' end, label, case when n = 0 then 'no rows touched' else n || ' rows touched' end;
exception when others then raise notice 'PASS % (refused: %)', label, sqlerrm; end $$;
create or replace function public.allowed(label text, q text) returns void language plpgsql as $$
declare n bigint; begin
  execute q; get diagnostics n = row_count;
  raise notice '% %', case when n > 0 then 'PASS' else 'FAIL' end, label;
exception when others then raise notice 'FAIL % (%)', label, sqlerrm; end $$;
create or replace function public.seen(tbl text, col text, who uuid) returns bigint language plpgsql as $$
declare n bigint; begin execute format('select count(*) from public.%I where %I = $1', tbl, col) into n using who; return n; end $$;

-- ===== as client A =====
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-00000000000a';
select t('A sees no ' || tbl || ' of B', seen(tbl, col, 'bbbbbbbb-0000-0000-0000-00000000000b') = 0) from (values
 ('profiles','id'),('client_settings','client_id'),('programs','client_id'),('workouts','client_id'),('sessions','client_id'),('suggestions','client_id'),
 ('change_log','client_id'),('form_checks','client_id'),('activities','client_id'),('checkins','client_id'),('mobility_checks','client_id'),
 ('push_subscriptions','user_id'),('app_errors','user_id'),('bookings','client_id')) v(tbl, col);
select t('A sees own program and sessions', seen('programs','client_id','aaaaaaaa-0000-0000-0000-00000000000a') = 1 and seen('sessions','client_id','aaaaaaaa-0000-0000-0000-00000000000a') = 1);
select t('A sees no invites', (select count(*) from invites) = 0);
select t('A sees the exercise library', (select count(*) from exercises) = 1);
select denied('A writes a session for B', $q$insert into sessions(client_id, workout_id, date) select 'bbbbbbbb-0000-0000-0000-00000000000b', id, '2026-11-03' from workouts limit 1$q$);
select denied('A edits B''s check-in', $q$update checkins set answers='{"x":1}' where client_id='bbbbbbbb-0000-0000-0000-00000000000b'$q$);
select denied('A edits their own settings', $q$update client_settings set data='{"units":"lb"}' where client_id='aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select denied('A edits their own program', $q$update programs set title='mine' where client_id='aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select denied('A approves their own suggestion', $q$update suggestions set status='approved' where client_id='aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select denied('A files an approved suggestion', $q$insert into suggestions(client_id, kind, summary, status) values ('aaaaaaaa-0000-0000-0000-00000000000a','load','x','approved')$q$);
select denied('A makes themselves coach', $q$update profiles set role='coach' where id='aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select denied('A changes their profile email', $q$update profiles set email='coach@x.com' where id='aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select allowed('A changes their own name', $q$update profiles set name='Alice M' where id='aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select denied('A renames B', $q$update profiles set name='hacked' where id='bbbbbbbb-0000-0000-0000-00000000000b'$q$);
select denied('A writes a log line "by coach"', $q$insert into change_log(client_id, by, text) values ('aaaaaaaa-0000-0000-0000-00000000000a','coach','Approved everything')$q$);
select allowed('A writes their own log line', $q$insert into change_log(client_id, by, text) values ('aaaaaaaa-0000-0000-0000-00000000000a','client','Finished')$q$);
select denied('A creates an invite', $q$insert into invites(code, name) values ('ZZZZ-ZZZZ','x')$q$);
select denied('A edits the exercise library', $q$update exercises set cues='x'$q$);
select denied('A deletes client B', $q$select delete_client('bbbbbbbb-0000-0000-0000-00000000000b')$q$);
select denied('A files a crash report as B', $q$insert into app_errors(user_id, message) values ('bbbbbbbb-0000-0000-0000-00000000000b','x')$q$);
select allowed('A files their own crash report', $q$insert into app_errors(message) values ('oops')$q$);
select denied('A reviews their own form check', $q$update form_checks set status='reviewed' where client_id='aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select t('A sees their own session booking', seen('bookings','client_id','aaaaaaaa-0000-0000-0000-00000000000a') = 1);
select denied('A marks their own session attended', $q$update bookings set status='attended' where client_id='aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select denied('A fakes a booking', $q$insert into bookings(invitee_uri, client_id, email, start_at, end_at) values ('fake','aaaaaaaa-0000-0000-0000-00000000000a','a@x.com', now(), now())$q$);
select t('A can read the booking links', (select count(*) from app_config) = 1);
select denied('A changes the booking links', $q$update app_config set value='{"inPersonUrl":"https://evil.example"}'$q$);
select t('A sees no progress photos', (select count(*) from photo_clients) + (select count(*) from photo_sets) = 0);
select denied('A adds a progress photo folder', $q$insert into photo_clients(name) values ('x')$q$);
select denied('A deletes progress photo sets', $q$delete from photo_sets$q$);
select denied('A reads the Calendly token', $q$select * from private_config$q$);
select denied('A hijacks B''s notification device', $q$update push_subscriptions set user_id='aaaaaaaa-0000-0000-0000-00000000000a' where user_id='bbbbbbbb-0000-0000-0000-00000000000b'$q$);
reset role;

-- ===== signed out =====
set role anon; set request.jwt.claim.sub = '';
select t('anon sees no ' || tbl, (select count(*) from (select 1) x where seen(tbl, col, 'aaaaaaaa-0000-0000-0000-00000000000a') > 0) = 0) from (values
 ('profiles','id'),('sessions','client_id'),('checkins','client_id'),('app_errors','user_id')) v(tbl, col);
select t('anon sees no exercise library', (select count(*) from exercises) = 0);
select denied('anon reads progress photos', $q$select * from photo_sets$q$);
select denied('anon claims an invite', $q$select claim_invite('ABCD-EFGH')$q$);
select denied('anon deletes a client', $q$select delete_client('aaaaaaaa-0000-0000-0000-00000000000a')$q$);
reset role;

-- ===== as the coach =====
set role authenticated; set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-00000000000c';
select t('coach sees both clients'' sessions', (select count(*) from sessions) = 2);
select t('coach sees progress photos', (select count(*) from photo_sets) = 1);
select allowed('coach adds a progress photo set', $q$insert into photo_sets(client_id, date, side) values ('dddddddd-0000-0000-0000-00000000000d', '2026-11-30', 'y.jpg')$q$);
select t('coach sees crash reports', (select count(*) from app_errors) >= 2);
select allowed('coach marks a session attended', $q$update bookings set status='attended' where client_id='bbbbbbbb-0000-0000-0000-00000000000b'$q$);
select allowed('coach saves the booking links', $q$update app_config set value='{"inPersonUrl":"https://calendly.com/euro/new"}' where key='calendly'$q$);
select denied('even the coach''s browser can''t read the Calendly token', $q$select * from private_config$q$);
select allowed('coach edits a client''s settings', $q$update client_settings set data='{"units":"lb"}' where client_id='bbbbbbbb-0000-0000-0000-00000000000b'$q$);
select denied('coach deletes themselves as a client', $q$select delete_client('cccccccc-0000-0000-0000-00000000000c')$q$);
select t('delete_client returns the name', delete_client('aaaaaaaa-0000-0000-0000-00000000000a') = 'Alice M');
reset role;
select t('nothing of A left in ' || tbl, seen(tbl, col, 'aaaaaaaa-0000-0000-0000-00000000000a') = 0) from (values
 ('profiles','id'),('client_settings','client_id'),('programs','client_id'),('workouts','client_id'),('sessions','client_id'),('suggestions','client_id'),
 ('change_log','client_id'),('form_checks','client_id'),('activities','client_id'),('checkins','client_id'),('mobility_checks','client_id'),
 ('push_subscriptions','user_id'),('app_errors','user_id'),('bookings','client_id')) v(tbl, col);
select t('A''s sign-in account is gone', (select count(*) from auth.users where id='aaaaaaaa-0000-0000-0000-00000000000a') = 0);
select t('client B untouched', seen('sessions','client_id','bbbbbbbb-0000-0000-0000-00000000000b') = 1);
