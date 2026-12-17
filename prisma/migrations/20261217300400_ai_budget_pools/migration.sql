-- M8 final fix pass: security re-check N1 (high), N2 (medium), N8 and N11.
--
-- N2: every building had its own AI month (production: $5) against a global
-- month of $20, and one free account may create five buildings a day, so
-- one account could take the whole global month in a day by uploading
-- scans. Now every building that nobody has vouched for — not the demo
-- template and not marked buildings.ai_trusted by the operator — also
-- spends from one shared 'open_month' pool of a quarter of the global
-- month, like the demo copies' 'demo_month' pool. Real buildings the
-- operator trusts keep their own month only. app_user cannot write
-- ai_trusted (no column grant; buildings are written by definer functions).
--
-- N8: a reservation's pool is stored on the ai_calls row (ai_calls.pool),
-- so settling still frees the right pool after the building was deleted
-- (a recycled demo copy sets building_id null).
--
-- N1: a reservation nobody settled (the Worker was cancelled after the
-- client went away, or the isolate died) was released by the cron at cost
-- 0, so a stream cut just before its end was free. It is now charged its
-- reserved estimate ('stale'). Reservations of batch items still in flight
-- (queued / submitted, up to 24 h) are left to the batch poller.
--
-- N11: in job context only the release job settles (any other job name was
-- accepted before).

alter table public.buildings add column ai_trusted boolean not null default false;
grant select (ai_trusted) on public.buildings to app_user;

alter table public.ai_calls add column pool public.budget_scope;
alter table public.ai_calls
  add constraint ai_calls_pool_chk check (pool is null or pool in ('demo_month', 'open_month'));

alter table public.budget_counters drop constraint budget_counters_scope_chk;
alter table public.budget_counters
  add constraint budget_counters_scope_chk
    check ((scope in ('global_month', 'demo_month', 'open_month')
            and building_id is null and user_id is null)
        or (scope = 'building_month' and building_id is not null and user_id is null)
        or (scope = 'user_day' and building_id is null and user_id is not null));

-- The shared pool a building's AI spend also counts against, or null for a
-- building with only its own month (the template, operator-trusted ones).
create function app_private.ai_pool(p_building uuid)
returns public.budget_scope
language sql stable security definer set search_path = ''
as $$
  select case
           when exists (select 1 from public.demo_copies d where d.building_id = p_building)
             then 'demo_month'::public.budget_scope
           when exists (select 1 from public.buildings b
                         where b.id = p_building and (b.is_demo_template or b.ai_trusted))
             then null
           else 'open_month'::public.budget_scope
         end
$$;
revoke all on function app_private.ai_pool(uuid) from public;

-- Reservations made before this migration: the pool their building had.
update public.ai_calls c
   set pool = 'demo_month'
 where c.status = 'reserved'
   and exists (select 1 from public.demo_copies d where d.building_id = c.building_id);

create or replace function app_private.reserve_ai_budget(
  p_building uuid, p_purpose public.ai_purpose, p_model text, p_prompt_version text,
  p_est bigint, p_idempotency_key text,
  p_user_day_limit bigint, p_building_month_limit bigint, p_global_month_limit bigint,
  p_fresh_only boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid   uuid := app.current_user_id();
  v_kind  text := app.current_actor_kind();
  v_day   date := (now() at time zone 'Europe/Prague')::date;
  v_month date := date_trunc('month', now() at time zone 'Europe/Prague')::date;
  v_daily boolean := v_uid is not null and p_user_day_limit is not null;
  v_pool  public.budget_scope;
  v_n     int;
  v_call  uuid;
  v_prior public.ai_calls;
begin
  if v_kind is null then
    raise exception 'no context' using errcode = '28000';
  end if;
  if v_kind = 'user' and p_building not in (select app.my_building_ids()) then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_est <= 0 then
    raise exception 'estimate must be positive' using errcode = '22023';
  end if;

  select * into v_prior from public.ai_calls where idempotency_key = p_idempotency_key;
  if found then
    if not p_fresh_only
       and v_prior.status = 'reserved'
       and v_prior.user_id is not distinct from v_uid
       and v_prior.building_id = p_building
       and v_prior.purpose = p_purpose then
      return v_prior.id;
    end if;
    raise exception 'idempotency key already used' using errcode = 'P0001', hint = 'conflict';
  end if;

  v_pool := app_private.ai_pool(p_building);

  insert into public.budget_counters (scope, building_id, user_id, period_start, limit_micro_usd)
  values ('global_month', null, null, v_month, p_global_month_limit),
         ('building_month', p_building, null, v_month,
          case when v_pool = 'demo_month' then p_building_month_limit / 10
               else p_building_month_limit end)
  on conflict (scope, building_id, user_id, period_start) do nothing;
  if v_pool is not null then
    insert into public.budget_counters (scope, building_id, user_id, period_start, limit_micro_usd)
    values (v_pool, null, null, v_month, p_global_month_limit / 4)
    on conflict (scope, building_id, user_id, period_start) do nothing;
  end if;
  if v_daily then
    insert into public.budget_counters (scope, building_id, user_id, period_start, limit_micro_usd)
    values ('user_day', null, v_uid, v_day, p_user_day_limit)
    on conflict (scope, building_id, user_id, period_start) do nothing;
  end if;

  with upd as (
    update public.budget_counters b
       set reserved_micro_usd = b.reserved_micro_usd + p_est, updated_at = now()
     where ((b.scope = 'global_month' and b.period_start = v_month)
         or (b.scope = 'building_month' and b.building_id = p_building and b.period_start = v_month)
         or (v_pool is not null and b.scope = v_pool and b.period_start = v_month)
         or (v_daily and b.scope = 'user_day' and b.user_id = v_uid and b.period_start = v_day))
       and b.spent_micro_usd + b.reserved_micro_usd + p_est <= b.limit_micro_usd
    returning b.id
  )
  select count(*) into v_n from upd;

  if v_n < 2 + (case when v_daily then 1 else 0 end) + (case when v_pool is not null then 1 else 0 end) then
    raise exception 'over budget' using errcode = 'P0001', hint = 'over_budget';
  end if;

  insert into public.ai_calls (building_id, user_id, purpose, model, prompt_version, status,
                               reserved_micro_usd, idempotency_key, request_id, pool)
  values (p_building, v_uid, p_purpose, left(p_model, 64), left(p_prompt_version, 40), 'reserved',
          p_est, p_idempotency_key, left(app.current_context()->>'rid', 64), v_pool)
  returning id into v_call;
  return v_call;
end;
$$;

create or replace function app.settle_ai_call(
  p_call uuid, p_cost bigint, p_input int, p_output int, p_cache_read int, p_cache_write int,
  p_latency_ms int, p_stop_reason text, p_refusal_category text, p_released boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c       public.ai_calls;
  v_day   date;
  v_month date;
begin
  if p_cost < 0 then
    raise exception 'cost must not be negative' using errcode = '22023';
  end if;
  update public.ai_calls
     set status = (case when p_released then 'released' else 'settled' end)::public.ai_call_status,
         cost_micro_usd = p_cost, input_tokens = p_input, output_tokens = p_output,
         cache_read_tokens = p_cache_read, cache_write_tokens = p_cache_write,
         latency_ms = p_latency_ms, stop_reason = left(p_stop_reason, 32),
         refusal_category = left(p_refusal_category, 64), settled_at = now(), updated_at = now()
   where id = p_call and status = 'reserved'
     and ((app.current_actor_kind() = 'user' and user_id is not distinct from app.current_user_id())
          or (app.current_actor_kind() = 'job'
              and app.current_context()->>'job' = 'release_reservations'))
  returning * into c;
  if not found then
    return;
  end if;

  v_day   := (c.created_at at time zone 'Europe/Prague')::date;
  v_month := date_trunc('month', c.created_at at time zone 'Europe/Prague')::date;
  update public.budget_counters
     set spent_micro_usd = spent_micro_usd + p_cost,
         reserved_micro_usd = greatest(reserved_micro_usd - c.reserved_micro_usd, 0),
         updated_at = now()
   where (scope = 'global_month' and period_start = v_month)
      or (c.pool is not null and scope = c.pool and period_start = v_month)
      or (scope = 'building_month' and building_id = c.building_id and period_start = v_month)
      or (scope = 'user_day' and user_id = c.user_id and period_start = v_day
          and c.purpose in ('chat', 'draft_reply'));  -- ingestion never reserved a day share
end;
$$;

create or replace function app.release_stale_ai_reservations(p_older_than interval)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  n int := 0;
begin
  perform app_private.require_job('release_reservations');
  -- Nobody settled these: the call may well have reached the model (a
  -- stream cut by the runtime), so the estimate is charged, never 0.
  for r in select c.id, c.reserved_micro_usd from public.ai_calls c
            where c.status = 'reserved' and c.created_at < now() - p_older_than
              and not exists (select 1 from public.batch_items bi
                               where bi.ai_call_id = c.id
                                 and bi.status in ('queued', 'submitted'))
            for update of c skip locked loop
    perform app.settle_ai_call(r.id, r.reserved_micro_usd, 0, 0, 0, 0, null, 'stale', null, false);
    n := n + 1;
  end loop;
  return n;
end;
$$;
