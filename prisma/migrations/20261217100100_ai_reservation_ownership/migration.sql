-- M8 security review C1, H1 (budget bypass by idempotency-key replay) and M1
-- (demo copies draining the one global AI month).
--
-- C1/H1: app.reserve_ai_budget returned the id of ANY existing ai_calls row
-- with the same idempotency key — settled, released, another user's, another
-- building's, another purpose's — without touching a counter, and the chat
-- and the drafted reply then called the model on it. Now:
--   * a replayed key returns the existing reservation only while it is still
--     'reserved' and belongs to the same user, building and purpose (an
--     ingestion step retried in the same attempt); anything else raises
--     hint 'conflict';
--   * the interactive paths (app.try_reserve_ai_budget: chat, drafts) never
--     reuse a reservation: any existing key is a conflict, so the model is
--     called only for a reservation created in the caller's own transaction.
--     The app also namespaces those keys by user id.
--
-- M1: every visitor's demo copy reserves against an extra 'demo_month' pool of a quarter of the global month, and a copy's own
-- building month is a tenth of an ordinary building's, so scripted demo
-- starts can never take more than 25 % of the month from real buildings.
-- Limits still come from the caller (env) for new periods, as before (I9).

alter table public.budget_counters drop constraint budget_counters_scope_chk;
alter table public.budget_counters
  add constraint budget_counters_scope_chk
    check ((scope in ('global_month', 'demo_month') and building_id is null and user_id is null)
        or (scope = 'building_month' and building_id is not null and user_id is null)
        or (scope = 'user_day' and building_id is null and user_id is not null));

-- Whether a building is a visitor's demo copy. The template is not: it is
-- seeded once by the operator (pnpm seed:demo --remote) on ordinary limits.
-- Not executable by any runtime role; called only by the definer functions.
create function app_private.is_demo_building(p_building uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.demo_copies d where d.building_id = p_building)
$$;
revoke all on function app_private.is_demo_building(uuid) from public;

-- The reservation itself. p_fresh_only: the caller will call the model on
-- the returned id, so a key seen before is always a conflict.
create function app_private.reserve_ai_budget(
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
  v_demo  boolean;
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

  v_demo := app_private.is_demo_building(p_building);

  insert into public.budget_counters (scope, building_id, user_id, period_start, limit_micro_usd)
  values ('global_month', null, null, v_month, p_global_month_limit),
         ('building_month', p_building, null, v_month,
          case when v_demo then p_building_month_limit / 10 else p_building_month_limit end)
  on conflict (scope, building_id, user_id, period_start) do nothing;
  if v_demo then
    insert into public.budget_counters (scope, building_id, user_id, period_start, limit_micro_usd)
    values ('demo_month', null, null, v_month, p_global_month_limit / 4)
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
         or (v_demo and b.scope = 'demo_month' and b.period_start = v_month)
         or (v_daily and b.scope = 'user_day' and b.user_id = v_uid and b.period_start = v_day))
       and b.spent_micro_usd + b.reserved_micro_usd + p_est <= b.limit_micro_usd
    returning b.id
  )
  select count(*) into v_n from upd;

  if v_n < 2 + (case when v_daily then 1 else 0 end) + (case when v_demo then 1 else 0 end) then
    raise exception 'over budget' using errcode = 'P0001', hint = 'over_budget';
  end if;

  insert into public.ai_calls (building_id, user_id, purpose, model, prompt_version, status,
                               reserved_micro_usd, idempotency_key, request_id)
  values (p_building, v_uid, p_purpose, left(p_model, 64), left(p_prompt_version, 40), 'reserved',
          p_est, p_idempotency_key, left(app.current_context()->>'rid', 64))
  returning id into v_call;
  return v_call;
end;
$$;
revoke all on function app_private.reserve_ai_budget(
  uuid, public.ai_purpose, text, text, bigint, text, bigint, bigint, bigint, boolean) from public;

-- Ingestion (job steps, which retry): the same reserved call of the same
-- step is returned; anything else under that key is a conflict.
create or replace function app.reserve_ai_budget(
  p_building uuid, p_purpose public.ai_purpose, p_model text, p_prompt_version text,
  p_est bigint, p_idempotency_key text,
  p_user_day_limit bigint, p_building_month_limit bigint, p_global_month_limit bigint)
returns uuid
language sql security definer set search_path = ''
as $$
  select app_private.reserve_ai_budget(p_building, p_purpose, p_model, p_prompt_version, p_est,
                                       p_idempotency_key, p_user_day_limit,
                                       p_building_month_limit, p_global_month_limit, false)
$$;

-- Chat and drafted replies: a fresh reservation or nothing. NULL when over
-- budget (the transaction goes on, see M3.2); 'conflict' is raised.
-- Now security definer, because it calls app_private.
create or replace function app.try_reserve_ai_budget(
  p_building uuid, p_purpose public.ai_purpose, p_model text, p_prompt_version text,
  p_est bigint, p_idempotency_key text,
  p_user_day_limit bigint, p_building_month_limit bigint, p_global_month_limit bigint)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_hint text;
begin
  return app_private.reserve_ai_budget(p_building, p_purpose, p_model, p_prompt_version, p_est,
                                       p_idempotency_key, p_user_day_limit,
                                       p_building_month_limit, p_global_month_limit, true);
exception when raise_exception then
  get stacked diagnostics v_hint = pg_exception_hint;
  if v_hint = 'over_budget' then
    return null;
  end if;
  raise;
end;
$$;

-- Settling also moves the demo pool of a demo building.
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
  v_demo  boolean;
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
     and (user_id is not distinct from app.current_user_id()
          or app.current_actor_kind() = 'job')
  returning * into c;
  if not found then
    return;
  end if;

  v_day   := (c.created_at at time zone 'Europe/Prague')::date;
  v_month := date_trunc('month', c.created_at at time zone 'Europe/Prague')::date;
  v_demo  := app_private.is_demo_building(c.building_id);
  update public.budget_counters
     set spent_micro_usd = spent_micro_usd + p_cost,
         reserved_micro_usd = greatest(reserved_micro_usd - c.reserved_micro_usd, 0),
         updated_at = now()
   where (scope = 'global_month' and period_start = v_month)
      or (v_demo and scope = 'demo_month' and period_start = v_month)
      or (scope = 'building_month' and building_id = c.building_id and period_start = v_month)
      or (scope = 'user_day' and user_id = c.user_id and period_start = v_day
          and c.purpose in ('chat', 'draft_reply'));  -- ingestion never reserved a day share
end;
$$;
