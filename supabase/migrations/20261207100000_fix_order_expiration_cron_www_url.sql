-- Fix order expiration pg_cron + pg_net target URL from bare domain
-- https://jianlian.shop/... (which 301-redirects POST -> GET and triggers 401)
-- to canonical https://www.jianlian.shop/api/internal/orders/expire?limit=10.

do $scheduler$
declare
  v_job_name constant text := 'expire-unpaid-orders-every-5-minutes';
  v_secret_name constant text := 'order_expiration_cron_secret';
  v_job_id bigint;
  v_secret_count integer;
  v_command constant text := $cron_command$
    select net.http_post(
      url := 'https://www.jianlian.shop/api/internal/orders/expire?limit=10',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'order_expiration_cron_secret'
        ),
        'Content-Type', 'application/json'
      ),
      body := jsonb_build_object(
        'limit', 10,
        'reason', 'payment_timeout'
      ),
      timeout_milliseconds := 15000
    ) as request_id;
  $cron_command$;
begin
  if pg_catalog.to_regclass('cron.job') is null then
    raise exception 'ORDER_EXPIRATION_CRON_JOB_TABLE_MISSING';
  end if;

  select count(*)
  into v_secret_count
  from vault.decrypted_secrets
  where name = v_secret_name
    and nullif(pg_catalog.btrim(decrypted_secret), '') is not null;

  if v_secret_count <> 1 then
    raise exception 'ORDER_EXPIRATION_CRON_SECRET_COUNT:%', v_secret_count;
  end if;

  for v_job_id in
    select jobid
    from cron.job
    where jobname = v_job_name
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    v_job_name,
    '*/5 * * * *',
    v_command
  );
end
$scheduler$;

-- Post-check: verify the scheduled job now targets canonical www.jianlian.shop
select jobid, jobname, schedule, active,
       command ilike '%https://www.jianlian.shop/api/internal/orders/expire?limit=10%' as uses_canonical_www_url
from cron.job
where jobname = 'expire-unpaid-orders-every-5-minutes';
