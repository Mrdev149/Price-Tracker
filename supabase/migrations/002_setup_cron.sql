-- Replace both placeholders before running this in the Supabase SQL editor.
-- Keep the real server URL and CRON_SECRET out of Git.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.trigger_price_check()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://YOUR-SERVER-URL/api/cron/check-prices',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer YOUR_CRON_SECRET'
    ),
    timeout_milliseconds := 60000
  );
end;
$$;

revoke execute on function public.trigger_price_check()
  from public, anon, authenticated;

select cron.unschedule(jobid)
from cron.job
where jobname = 'daily-price-check';

select cron.schedule(
  'daily-price-check',
  '0 9 * * *',
  'select public.trigger_price_check();'
);