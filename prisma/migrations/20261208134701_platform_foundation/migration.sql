-- Paměť domu — platform foundation (M0).
--
-- The parts of db/rls.sql that the M0 walking skeleton needs before any domain
-- table exists: extensions, the two runtime roles, the helper schemas and the
-- signed per-transaction context (ADR 0004). Tables, policies and the
-- membership helpers follow in M1, each table with its RLS in one migration
-- (ADR 0005).

-- ─── Extensions ────────────────────────────────────────────────────────────
create extension if not exists vector;    -- pgvector 0.8.x (halfvec)
create extension if not exists unaccent;
create extension if not exists pg_trgm;
create extension if not exists pgcrypto;  -- hmac(), digest()

-- ─── Roles ─────────────────────────────────────────────────────────────────
-- Created NOLOGIN here; `pnpm db:bootstrap-roles` (run by the owner, once per
-- environment) grants LOGIN with a generated password that never enters git.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin nobypassrls noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'auth_svc') then
    create role auth_svc nologin nobypassrls noinherit;
  end if;
end $$;

-- ─── Schemas and default privileges ────────────────────────────────────────
create schema if not exists app;          -- helper functions callable by app_user
create schema if not exists app_private;  -- secrets and maintenance; no direct access

revoke all on schema app_private from public;
revoke create on schema public from public;
grant usage on schema public to app_user, auth_svc;
grant usage on schema app to app_user;

-- Functions are executable by PUBLIC by default: turn that off for new ones.
alter default privileges revoke execute on functions from public;
alter default privileges in schema app revoke execute on functions from public;
alter default privileges in schema app_private revoke execute on functions from public;

-- ─── Secret for the signed context ─────────────────────────────────────────
-- Written by `pnpm db:set-context-key` (owner connection), never by a migration.
-- Rotation: copy the old value to 'context_hmac_key_previous' first.
create table app_private.settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
revoke all on app_private.settings from public, app_user, auth_svc;

-- ─── Signed context ────────────────────────────────────────────────────────
-- app.ctx = base64url(json payload) || '.' || hex(hmac_sha256(key, base64url part))
-- payload = {"k":"user","uid":<uuid>,"exp":<epoch s>,"rid":<request id>}
--        or {"k":"job","job":<name>,"exp":<epoch s>,"rid":<request id>}

-- Verifies app.ctx and returns its payload, or NULL when unset.
-- Raises on a malformed, forged or expired context (loud failures in tests).
create function app.current_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw      text := current_setting('app.ctx', true);
  part_b64 text;
  part_sig text;
  key_cur  text;
  key_prev text;
  payload  jsonb;
begin
  if raw is null or raw = '' then
    return null;
  end if;

  part_b64 := split_part(raw, '.', 1);
  part_sig := split_part(raw, '.', 2);
  if part_b64 !~ '^[A-Za-z0-9_-]+$' or part_sig !~ '^[0-9a-f]{64}$' then
    raise exception 'app.ctx malformed' using errcode = '28000';
  end if;

  select value into key_cur  from app_private.settings where key = 'context_hmac_key';
  select value into key_prev from app_private.settings where key = 'context_hmac_key_previous';
  if key_cur is null then
    raise exception 'context key not configured' using errcode = '28000';
  end if;

  if part_sig <> encode(public.hmac(part_b64, key_cur, 'sha256'), 'hex')
     and (key_prev is null or part_sig <> encode(public.hmac(part_b64, key_prev, 'sha256'), 'hex')) then
    raise exception 'app.ctx signature invalid' using errcode = '28000';
  end if;

  -- base64url → base64 → jsonb
  payload := convert_from(
    decode(
      rpad(translate(part_b64, '-_', '+/'),
           ((length(part_b64) + 3) / 4) * 4, '='),
      'base64'),
    'utf8')::jsonb;

  -- A payload without exp counts as expired.
  if coalesce((payload->>'exp')::bigint, 0) < extract(epoch from now())::bigint then
    raise exception 'app.ctx expired' using errcode = '28000';
  end if;

  return payload;
end;
$$;

create function app.current_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when c->>'k' = 'user' then (c->>'uid')::uuid end
  from (select app.current_context() as c) s
$$;

create function app.current_actor_kind()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select app.current_context()->>'k'
$$;

grant execute on function app.current_context(), app.current_user_id(), app.current_actor_kind()
  to app_user;
