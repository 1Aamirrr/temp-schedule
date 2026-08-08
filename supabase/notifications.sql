-- ============================================================================
-- ALWAYS-ON Telegram notifications (Supabase pg_cron + pg_net)
-- ============================================================================
-- This is the authoritative notification mechanism. It runs *inside* Supabase
-- every minute, so it keeps working while your Mac and Vercel are idle.
-- Vercel (Hobby) cron only runs once per day — NOT enough for 5-minute alerts.
--
-- The app-level /api/notify/check and /api/notify/test endpoints still exist
-- for MANUAL testing only. Do NOT schedule the app-level cron; this file is
-- authoritative.
--
-- RUN THIS ONCE in Supabase SQL editor:
--   Dashboard -> SQL Editor -> New query -> paste this whole file -> Run.
--   You can run it again safely (it is idempotent).
--
-- Requirements (both available on Supabase free tier):
--   - pg_cron  (background job scheduler)
--   - pg_net   (HTTP calls from inside Postgres)
--
-- Note on timezones: pg_cron evaluates schedules in the database's timezone,
-- which is UTC on Supabase (cron.timezone defaults to GMT). All of the
-- functions below convert to IST themselves with `at time zone
-- 'Asia/Kolkata'`, so their output is correct regardless of the DB timezone.
-- The daily-summary job is scheduled at 02:30 UTC, which is 08:00 IST.
--
-- After running this file, confirm with:
--   select * from cron.job;
--   select * from cron.job_run_details order by start_time desc limit 10;
-- ============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- notified flags on timetable + tasks (idempotent). send_notifications()
-- below reads/writes both columns, so they must exist.
alter table public.timetable add column if not exists notified boolean not null default false;
alter table public.tasks add column if not exists notified boolean not null default false;

-- ---------------------------------------------------------------------------
-- public.send_notifications() — runs every minute.
-- Reads bot token + chat id from user_settings (row id = 1). If missing it
-- does nothing (no errors). Every send is wrapped so one failure never aborts
-- the whole run.
-- ---------------------------------------------------------------------------
create or replace function public.send_notifications()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  bot_token text;
  chat_id text;
  ist_time time := (now() at time zone 'Asia/Kolkata')::time;
  ist_today text := trim(to_char(now() at time zone 'Asia/Kolkata', 'Day'));
  payload jsonb;
  rec record;
begin
  select telegram_bot_token, telegram_chat_id into bot_token, chat_id
  from public.user_settings
  where id = 1;

  if bot_token is null or chat_id is null then
    return;
  end if;

  -- Classes: today (IST), not notified yet, starting within the next 5 minutes.
  for rec in
    select *
    from public.timetable
    where day_of_week = ist_today
      and notified = false
      and start_time::time between ist_time and ist_time + interval '5 minutes'
  loop
    begin
      payload := jsonb_build_object(
        'chat_id', chat_id,
        'text', format('⏰ %s starts at %s', rec.title, to_char(rec.start_time, 'HH24:MI'))
      );
      perform net.http_post(
        url     := format('https://api.telegram.org/bot%s/sendMessage', bot_token),
        body    := payload,
        headers := jsonb_build_object('Content-Type', 'application/json')
      );
      update public.timetable set notified = true where id = rec.id;
    exception when others then
      raise notice 'send_notifications: class % failed: %', rec.id, sqlerrm;
    end;
  end loop;

  -- Tasks: pending, not notified yet, due within the next 60 minutes.
  for rec in
    select *
    from public.tasks
    where status = 'pending'
      and notified = false
      and due_at between now() and now() + interval '60 minutes'
  loop
    begin
      payload := jsonb_build_object(
        'chat_id', chat_id,
        'text', format(
          '⏳ %s due at %s',
          rec.title,
          to_char(rec.due_at at time zone 'Asia/Kolkata', 'HH24:MI')
        )
      );
      perform net.http_post(
        url     := format('https://api.telegram.org/bot%s/sendMessage', bot_token),
        body    := payload,
        headers := jsonb_build_object('Content-Type', 'application/json')
      );
      update public.tasks set notified = true where id = rec.id;
    exception when others then
      raise notice 'send_notifications: task % failed: %', rec.id, sqlerrm;
    end;
  end loop;

  -- Daily reset.
  -- Classes not scheduled today: allow them to be re-notified on their day.
  update public.timetable
  set notified = false
  where day_of_week <> ist_today
    and notified = true;

  -- Tasks that are done, or no longer due within the window: allow re-notify.
  -- (A task due again later gets re-notified; stale/completed ones never fire.)
  update public.tasks
  set notified = false
  where notified = true
    and (status = 'done' or due_at > now() + interval '60 minutes');
end;
$$;

-- ---------------------------------------------------------------------------
-- public.send_daily_summary() — runs at 8:00 AM IST every day.
-- One message: today's classes (by start time) + up to 15 pending tasks
-- (by due time), all formatted in IST.
-- ---------------------------------------------------------------------------
create or replace function public.send_daily_summary()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  bot_token text;
  chat_id text;
  ist_today text := trim(to_char(now() at time zone 'Asia/Kolkata', 'Day'));
  msg text := '';
  has_class boolean := false;
  has_task boolean := false;
  rec record;
begin
  select telegram_bot_token, telegram_chat_id into bot_token, chat_id
  from public.user_settings
  where id = 1;

  if bot_token is null or chat_id is null then
    return;
  end if;

  msg := format('📋 Today''s plan — %s', ist_today);

  msg := msg || E'\n\nClasses:';
  for rec in
    select *
    from public.timetable
    where day_of_week = ist_today
    order by start_time
  loop
    msg := msg || format(
      E'\n• %s (%s–%s)',
      rec.title,
      to_char(rec.start_time, 'HH24:MI'),
      to_char(rec.end_time, 'HH24:MI')
    );
    has_class := true;
  end loop;
  if not has_class then
    msg := msg || E'\n• None';
  end if;

  msg := msg || E'\n\nPending tasks:';
  for rec in
    select *
    from public.tasks
    where status = 'pending'
      and due_at >= now()
    order by due_at
    limit 15
  loop
    msg := msg || format(
      E'\n• %s · %s IST',
      rec.title,
      to_char(rec.due_at at time zone 'Asia/Kolkata', 'HH24:MI')
    );
    has_task := true;
  end loop;
  if not has_task then
    msg := msg || E'\n• None';
  end if;

  perform net.http_post(
    url     := format('https://api.telegram.org/bot%s/sendMessage', bot_token),
    body    := jsonb_build_object('chat_id', chat_id, 'text', msg),
    headers := jsonb_build_object('Content-Type', 'application/json')
  );
exception when others then
  raise notice 'send_daily_summary failed: %', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------------------
-- Schedule the jobs (idempotent: drop existing jobs with these names first).
--
-- Timezone note: pg_cron evaluates schedules in the database's timezone,
-- which is UTC on Supabase. The timezone-aware scheduler is not available on
-- older pg_cron builds, so the daily summary uses a plain UTC cron expression:
--   08:00 IST == 02:30 UTC  ->  schedule '30 2 * * *'
-- The functions themselves convert to IST internally (`at time zone
-- 'Asia/Kolkata'`), so the messages are always correct regardless of the DB
-- timezone.
--
-- Only cron.schedule / cron.unschedule / cron.job are used below, so this
-- file runs on every pg_cron version Supabase ships.
-- ---------------------------------------------------------------------------
select cron.unschedule(jobid)
from cron.job
where jobname in ('schedule-notify-1min', 'schedule-daily-summary');

select cron.schedule(
  'schedule-notify-1min',
  '* * * * *',
  $$ select public.send_notifications(); $$
);

-- Daily summary: 02:30 UTC == 08:00 IST, every day.
select cron.schedule(
  'schedule-daily-summary',
  '30 2 * * *',
  $$ select public.send_daily_summary(); $$
);

-- ---------------------------------------------------------------------------
-- Verify the jobs are active:
--   select jobid, jobname, schedule, command, active from cron.job;
-- See recent runs (ok = true means it ran):
--   select jobname, status, return_message, start_time
--   from cron.job_run_details
--   order by start_time desc
--   limit 10;
-- ---------------------------------------------------------------------------
