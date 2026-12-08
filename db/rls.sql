-- ════════════════════════════════════════════════════════════════════════════
-- Paměť domu — roles, RLS policies, helper functions and triggers (DRAFT)
--
-- Status: reviewed draft for M1. The engineer splits it into Prisma migrations
-- (ADR 0005): each table's RLS + policies go into the migration that creates
-- the table. Target: Postgres 17 on Neon (and pgvector/pgvector:pg17 locally).
--
-- Model (ADR 0004):
--   * Runtime role app_user: LOGIN, NOBYPASSRLS, owns nothing; FORCE RLS on
--     every table.
--   * Every transaction starts with
--       select set_config('app.ctx', '<base64url(payload)>.<hex hmac>', true);
--     payload = {"k":"user","uid":"<uuid>","exp":<epoch>,"rid":"<request id>"[,"mcp":true]}
--            or {"k":"job","job":"<name>","exp":<epoch>,"rid":"..."}.
--   * Policies trust ONLY the verified user id; membership, role and unit
--     ownership are looked up here, never taken from the application.
--   * auth_* tables belong to auth_svc (Better Auth); app_user cannot read them.
--   * Security-definer functions are owned by the migration owner, which
--     bypasses RLS (neondb_owner on Neon; postgres locally). M1 test T2 asserts
--     rolbypassrls for the owner — if false, add explicit owner policies.
--   * There is no Supabase here: no auth.uid(), no storage.objects. Files are
--     in R2 and every read is authorised by the documents policy (ADR 0007).
-- ════════════════════════════════════════════════════════════════════════════

-- ─── 0. Extensions and text search ──────────────────────────────────────────
create extension if not exists vector;    -- pgvector 0.8.x (halfvec)
create extension if not exists unaccent;
create extension if not exists pg_trgm;
create extension if not exists pgcrypto;  -- hmac(), digest()

-- Postgres ships no Czech stemmer: simple + unaccent; embeddings handle morphology.
create text search configuration public.cs_simple (copy = pg_catalog.simple);
alter text search configuration public.cs_simple
  alter mapping for hword, hword_part, word with public.unaccent, pg_catalog.simple;

-- ─── 1. Roles (created NOLOGIN here; LOGIN + password set once per environment
--        by `pnpm db:bootstrap-roles`, run by the owner — never in git) ───────
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin nobypassrls noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'auth_svc') then
    create role auth_svc nologin nobypassrls noinherit;
  end if;
end $$;
-- bootstrap (per environment, NOT a migration):
--   alter role app_user login password '<generated>';
--   alter role auth_svc login password '<generated>';

-- ─── 2. Schemas and default privileges ──────────────────────────────────────
create schema if not exists app;          -- helper functions callable by app_user
create schema if not exists app_private;  -- secrets + maintenance; no direct access

revoke all on schema app_private from public;
revoke create on schema public from public;
grant usage on schema public to app_user, auth_svc;
grant usage on schema app to app_user;

-- Functions are executable by PUBLIC by default: turn that off for new ones.
alter default privileges revoke execute on functions from public;
alter default privileges in schema app revoke execute on functions from public;
alter default privileges in schema app_private revoke execute on functions from public;

-- ─── 3. Secrets for the signed context ──────────────────────────────────────
create table if not exists app_private.settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
revoke all on app_private.settings from public, app_user, auth_svc;
-- Written by `pnpm db:set-context-key` (owner connection) from DB_CONTEXT_HMAC_KEY:
--   insert into app_private.settings(key, value) values ('context_hmac_key', $1)
--   on conflict (key) do update set value = excluded.value, updated_at = now();
-- Rotation: copy the old value to 'context_hmac_key_previous' first.

-- ─── 4. Context functions ───────────────────────────────────────────────────

-- Verifies app.ctx and returns its payload, or NULL when unset.
-- Raises on a malformed, forged or expired context (loud failures in tests).
create or replace function app.current_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw        text := current_setting('app.ctx', true);
  part_b64   text;
  part_sig   text;
  key_cur    text;
  key_prev   text;
  payload    jsonb;
begin
  if raw is null or raw = '' then
    return null;
  end if;

  part_b64 := split_part(raw, '.', 1);
  part_sig := split_part(raw, '.', 2);
  if part_b64 = '' or part_sig !~ '^[0-9a-f]{64}$' then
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

  if (payload->>'exp')::bigint < extract(epoch from now())::bigint then
    raise exception 'app.ctx expired' using errcode = '28000';
  end if;

  return payload;
end;
$$;

create or replace function app.current_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when c->>'k' = 'user' then (c->>'uid')::uuid end
  from (select app.current_context() as c) s
$$;

create or replace function app.current_actor_kind()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select app.current_context()->>'k'
$$;

-- ─── 5. Membership helpers (set-returning; use as `in (select …)` so the
--        planner evaluates them once per statement) ─────────────────────────
create or replace function app.my_building_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.building_id
  from public.memberships m
  where m.user_id = app.current_user_id()
    and m.status = 'active'
$$;

create or replace function app.my_board_building_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.building_id
  from public.memberships m
  where m.user_id = app.current_user_id()
    and m.status = 'active'
    and m.role = 'board'
$$;

create or replace function app.my_membership_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.id
  from public.memberships m
  where m.user_id = app.current_user_id()
    and m.status = 'active'
$$;

create or replace function app.my_unit_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select uo.unit_id
  from public.unit_owners uo
  join public.memberships m on m.id = uo.membership_id
  where m.user_id = app.current_user_id()
    and m.status = 'active'
$$;

-- Users whose profile a board member may see (members of buildings they run).
create or replace function app.board_visible_user_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.user_id
  from public.memberships m
  where m.building_id in (select app.my_board_building_ids())
$$;

grant execute on function
  app.current_context(), app.current_user_id(), app.current_actor_kind(),
  app.my_building_ids(), app.my_board_building_ids(), app.my_membership_ids(),
  app.my_unit_ids(), app.board_visible_user_ids()
to app_user;

-- ─── 6. Constraints and indexes Prisma cannot express ──────────────────────
alter table public.documents
  add constraint documents_unit_visibility_chk
  check ((visibility = 'unit') = (unit_id is not null));

create unique index documents_building_sha_uq
  on public.documents (building_id, file_sha256) where deleted_at is null;

-- Drive keyset index made partial (replaces the Prisma one in the migration).
create index documents_drive_live_idx
  on public.documents (building_id, created_at desc, id) where deleted_at is null;

create index documents_title_trgm_idx
  on public.documents using gin (title gin_trgm_ops);

alter table public.obligations
  add constraint obligations_visibility_chk check (visibility in ('board', 'owners'));

create index memberships_user_active_idx
  on public.memberships (user_id, building_id) where status = 'active';

create unique index budget_counters_period_uq
  on public.budget_counters (scope, building_id, user_id, period_start) nulls not distinct;
alter table public.budget_counters
  add constraint budget_counters_nonneg_chk
  check (spent_micro_usd >= 0 and reserved_micro_usd >= 0 and limit_micro_usd >= 0);

-- chunks: the migration creates these instead of Prisma's plain columns.
alter table public.chunks drop column if exists tsv;
alter table public.chunks
  add column tsv tsvector
  generated always as (
    to_tsvector('public.cs_simple'::regconfig, coalesce(heading, '') || ' ' || text)
  ) stored;
create index chunks_tsv_gin on public.chunks using gin (tsv);
-- embedding halfvec(1024) is created by Prisma (Unsupported). No ANN index in
-- the MVP: exact scan within a building (ADR 0009). Later:
--   create index chunks_embedding_hnsw on public.chunks
--     using hnsw (embedding halfvec_cosine_ops);

-- ─── 7. Generic triggers ───────────────────────────────────────────────────
create or replace function app_private.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
-- Applied to every table with updated_at (generated in the migration):
--   create trigger set_updated_at before update on public.<table>
--     for each row execute function app_private.set_updated_at();

-- Children copy visibility from their document on insert; the app cannot
-- choose a laxer visibility than the document's.
create or replace function app_private.copy_document_visibility()
returns trigger language plpgsql security definer set search_path = '' as $$
declare d record;
begin
  select building_id, visibility, unit_id, published
    into d
    from public.documents where id = new.document_id;
  if not found then
    raise exception 'document % not found', new.document_id;
  end if;
  new.building_id := d.building_id;
  new.visibility  := d.visibility;
  new.unit_id     := d.unit_id;
  new.published   := d.published;
  return new;
end;
$$;

create trigger copy_visibility before insert or update of document_id on public.document_pages
  for each row execute function app_private.copy_document_visibility();
create trigger copy_visibility before insert or update of document_id on public.chunks
  for each row execute function app_private.copy_document_visibility();
create trigger copy_visibility before insert or update of document_id on public.extracted_fields
  for each row execute function app_private.copy_document_visibility();
create trigger copy_visibility before insert or update of document_id on public.resolutions
  for each row execute function app_private.copy_document_visibility();
create trigger copy_visibility before insert or update of document_id on public.contracts
  for each row execute function app_private.copy_document_visibility();
create trigger copy_visibility before insert or update of document_id on public.inspections
  for each row execute function app_private.copy_document_visibility();

-- A document's visibility change propagates in the same transaction.
create or replace function app_private.propagate_document_visibility()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.visibility, new.unit_id, new.published)
     is distinct from (old.visibility, old.unit_id, old.published) then
    update public.document_pages   set visibility = new.visibility, unit_id = new.unit_id, published = new.published where document_id = new.id;
    update public.chunks           set visibility = new.visibility, unit_id = new.unit_id, published = new.published where document_id = new.id;
    update public.extracted_fields set visibility = new.visibility, unit_id = new.unit_id, published = new.published where document_id = new.id;
    update public.resolutions      set visibility = new.visibility, unit_id = new.unit_id, published = new.published where document_id = new.id;
    update public.contracts        set visibility = new.visibility, unit_id = new.unit_id, published = new.published where document_id = new.id;
    update public.inspections      set visibility = new.visibility, unit_id = new.unit_id, published = new.published where document_id = new.id;
    -- Messages that cited this document get flagged; the UI hides their quotes
    -- for viewers who can no longer see the source.
    update public.messages m set citations_revoked = true
     where m.citations @> jsonb_build_array(jsonb_build_object('documentId', new.id::text));
  end if;
  return new;
end;
$$;

create trigger propagate_visibility after update of visibility, unit_id, published on public.documents
  for each row execute function app_private.propagate_document_visibility();

-- Never leave a building without an active board member.
create or replace function app_private.guard_last_board_member()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'board' and old.status = 'active'
     and (new.role <> 'board' or new.status <> 'active') then
    if not exists (
      select 1 from public.memberships
       where building_id = old.building_id and id <> old.id
         and role = 'board' and status = 'active') then
      raise exception 'a building needs at least one active board member' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_last_board before update of role, status on public.memberships
  for each row execute function app_private.guard_last_board_member();

-- Profile on sign-up: Better Auth (auth_svc) inserts auth_users; we create the
-- app-owned profile. auth_svc gets no privileges on profiles.
create or replace function app_private.create_profile_for_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, email, locale, created_at, updated_at)
  values (new.id,
          coalesce(nullif(trim(new.name), ''), split_part(new.email, '@', 1)),
          new.email, 'cs', now(), now())
  on conflict (id) do update set email = excluded.email, updated_at = now();
  return new;
end;
$$;

create trigger create_profile after insert or update of email on public.auth_users
  for each row execute function app_private.create_profile_for_user();

-- Foreign key from profiles to the identity table (also declared in Prisma):
--   profiles.id → auth_users.id on delete cascade

-- ─── 8. Enable + FORCE RLS on every table in public ────────────────────────
do $$
declare t text;
begin
  foreach t in array array[
    'auth_users','auth_sessions','auth_accounts','auth_verifications','auth_jwks',
    'profiles','buildings','units','memberships','unit_owners','invites',
    'documents','document_pages','chunks','ingest_steps','extracted_fields',
    'resolutions','contracts','inspections','obligations',
    'conversations','messages','requests','request_messages','request_reads',
    'announcements','ai_calls','budget_counters','mcp_connections','audit_log'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;
-- CI test T2 fails if any table in public lacks relrowsecurity / relforcerowsecurity.

-- ─── 9. Grants (least privilege) ───────────────────────────────────────────
revoke all on all tables in schema public from public;

grant select, insert, update, delete on
  public.auth_users, public.auth_sessions, public.auth_accounts,
  public.auth_verifications, public.auth_jwks
to auth_svc;
-- (+ auth_oauth_* tables generated for @better-auth/mcp in M6)

grant select, update on public.profiles to app_user;
grant select, update on public.buildings, public.memberships to app_user;  -- inserts only via app.create_building / app.redeem_invite
grant select, insert, update on
  public.units, public.invites,
  public.documents, public.document_pages, public.chunks, public.ingest_steps,
  public.extracted_fields, public.resolutions, public.contracts,
  public.inspections, public.obligations, public.conversations, public.messages,
  public.requests, public.request_messages, public.request_reads,
  public.announcements, public.mcp_connections
to app_user;
grant delete on
  public.units, public.unit_owners, public.document_pages, public.chunks,
  public.extracted_fields, public.conversations, public.messages,
  public.request_reads
to app_user;
grant select, insert on public.unit_owners to app_user;
grant select on public.ai_calls, public.budget_counters, public.audit_log to app_user;
-- ai_calls, budget_counters and audit_log are written only through
-- security-definer functions (sections 11–12).

-- ─── 10. Policies ───────────────────────────────────────────────────────────
-- Notation: ME = (select app.current_user_id())
--           MEMBER_OF(b) = b in (select app.my_building_ids())
--           BOARD_OF(b)  = b in (select app.my_board_building_ids())
-- Visibility predicate V used on documents and every denormalised child:
--   BOARD_OF(building_id)
--   or (published and MEMBER_OF(building_id)
--       and (visibility = 'owners'
--            or (visibility = 'unit' and unit_id in (select app.my_unit_ids()))))

-- auth_* : only auth_svc, never app_user (which also has no grants).
create policy auth_users_svc on public.auth_users to auth_svc using (true) with check (true);
create policy auth_sessions_svc on public.auth_sessions to auth_svc using (true) with check (true);
create policy auth_accounts_svc on public.auth_accounts to auth_svc using (true) with check (true);
create policy auth_verifications_svc on public.auth_verifications to auth_svc using (true) with check (true);
create policy auth_jwks_svc on public.auth_jwks to auth_svc using (true) with check (true);

-- profiles
create policy profiles_select on public.profiles for select to app_user
  using (id = (select app.current_user_id())
         or id in (select app.board_visible_user_ids()));
create policy profiles_update_self on public.profiles for update to app_user
  using (id = (select app.current_user_id()))
  with check (id = (select app.current_user_id()));

-- buildings (creation goes through app.create_building())
create policy buildings_select on public.buildings for select to app_user
  using (id in (select app.my_building_ids()));
create policy buildings_update on public.buildings for update to app_user
  using (id in (select app.my_board_building_ids()))
  with check (id in (select app.my_board_building_ids()));

-- units
create policy units_select on public.units for select to app_user
  using (building_id in (select app.my_building_ids()));
create policy units_write on public.units for all to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));
-- (FOR ALL also covers select for board; select policies are OR-ed.)

-- memberships (inserted only by app.create_building / app.redeem_invite)
create policy memberships_select on public.memberships for select to app_user
  using (user_id = (select app.current_user_id())
         or building_id in (select app.my_board_building_ids()));
create policy memberships_update on public.memberships for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- unit_owners
create policy unit_owners_select on public.unit_owners for select to app_user
  using (membership_id in (select app.my_membership_ids())
         or building_id in (select app.my_board_building_ids()));
create policy unit_owners_write on public.unit_owners for insert to app_user
  with check (building_id in (select app.my_board_building_ids()));
create policy unit_owners_delete on public.unit_owners for delete to app_user
  using (building_id in (select app.my_board_building_ids()));

-- invites: board only (redemption via app.redeem_invite)
create policy invites_board on public.invites for all to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids())
              and created_by_id = (select app.current_user_id()));

-- documents: soft-deleted rows are visible to the board only
create policy documents_select on public.documents for select to app_user
  using (
    building_id in (select app.my_board_building_ids())
    or (deleted_at is null and published
        and building_id in (select app.my_building_ids())
        and (visibility = 'owners'
             or (visibility = 'unit' and unit_id in (select app.my_unit_ids()))))
  );
create policy documents_insert on public.documents for insert to app_user
  with check (building_id in (select app.my_board_building_ids())
              and uploaded_by_id = (select app.current_user_id()));
create policy documents_update on public.documents for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- Denormalised children: same predicate V for select, board for writes.
-- (Generated in the migration for: document_pages, chunks, extracted_fields,
--  resolutions, inspections. Shown in full for chunks — the hot path.)
create policy chunks_select on public.chunks for select to app_user
  using (
    building_id in (select app.my_board_building_ids())
    or (published
        and building_id in (select app.my_building_ids())
        and (visibility = 'owners'
             or (visibility = 'unit' and unit_id in (select app.my_unit_ids()))))
  );
create policy chunks_write on public.chunks for all to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- … identical pairs: document_pages_select / _write, extracted_fields_select /
--   _write, resolutions_select / _write, inspections_select / _write.

-- contracts register: board only (the contract document itself follows V)
create policy contracts_board on public.contracts for all to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- ingestion state: board only (consumer runs as the uploading board member)
create policy ingest_steps_board on public.ingest_steps for all to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- obligations: board all; owners only confirmed items marked for owners
create policy obligations_select on public.obligations for select to app_user
  using (building_id in (select app.my_board_building_ids())
         or (visibility = 'owners' and review_status = 'confirmed'
             and building_id in (select app.my_building_ids())));
create policy obligations_write on public.obligations for all to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- conversations and messages: private to their user (the board cannot read them)
create policy conversations_own on public.conversations for all to app_user
  using (user_id = (select app.current_user_id())
         and building_id in (select app.my_building_ids()))
  with check (user_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids()));
create policy messages_own on public.messages for all to app_user
  using (user_id = (select app.current_user_id())
         and building_id in (select app.my_building_ids()))
  with check (user_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids())
              and conversation_id in (select c.id from public.conversations c));

-- requests: author + board
create policy requests_select on public.requests for select to app_user
  using (building_id in (select app.my_board_building_ids())
         or (author_id = (select app.current_user_id())
             and building_id in (select app.my_building_ids())));
create policy requests_insert on public.requests for insert to app_user
  with check (author_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids())
              and status = 'open');
create policy requests_update on public.requests for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- request_messages: whoever can see the request; board replies flagged honestly
create policy request_messages_select on public.request_messages for select to app_user
  using (request_id in (select r.id from public.requests r));   -- RLS of requests applies
create policy request_messages_insert on public.request_messages for insert to app_user
  with check (author_id = (select app.current_user_id())
              and request_id in (select r.id from public.requests r)
              and is_board_reply = (building_id in (select app.my_board_building_ids())));

create policy request_reads_own on public.request_reads for all to app_user
  using (user_id = (select app.current_user_id()))
  with check (user_id = (select app.current_user_id())
              and request_id in (select r.id from public.requests r));

-- announcements
create policy announcements_select on public.announcements for select to app_user
  using (building_id in (select app.my_board_building_ids())
         or (status = 'published' and building_id in (select app.my_building_ids())));
create policy announcements_write on public.announcements for all to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- MCP connections: private to the member
create policy mcp_connections_own on public.mcp_connections for all to app_user
  using (user_id = (select app.current_user_id()))
  with check (user_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids()));

-- usage: own rows; the board sees its building's totals
create policy ai_calls_select on public.ai_calls for select to app_user
  using (user_id = (select app.current_user_id())
         or building_id in (select app.my_board_building_ids()));
create policy budget_counters_select on public.budget_counters for select to app_user
  using ((scope = 'user_day' and user_id = (select app.current_user_id()))
         or (scope = 'building_month' and building_id in (select app.my_board_building_ids())));

-- audit: board reads its building's trail; nobody updates or deletes
create policy audit_log_select on public.audit_log for select to app_user
  using (building_id in (select app.my_board_building_ids()));

-- ─── 11. Domain functions (security definer, user context) ─────────────────

create or replace function app.audit(p_building uuid, p_action text, p_target_type text,
                                     p_target_id uuid, p_metadata jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare ctx jsonb := app.current_context();
begin
  if ctx is null then raise exception 'no context'; end if;
  if ctx->>'k' = 'user' and p_building not in (select app.my_building_ids()) then
    raise exception 'not a member';
  end if;
  insert into public.audit_log (building_id, actor_user_id, actor_kind, action,
                                target_type, target_id, metadata, request_id)
  values (p_building, app.current_user_id(),
          case when ctx->>'k' = 'job' then 'job'::public.actor_kind
               when ctx ? 'mcp' then 'mcp'::public.actor_kind
               else 'user'::public.actor_kind end,
          p_action, p_target_type, p_target_id, p_metadata, ctx->>'rid');
end;
$$;

-- Creates a building and makes the caller its first board member.
create or replace function app.create_building(p_name text, p_city text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.current_user_id(); v_id uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  insert into public.buildings (name, city, created_by_id, created_at, updated_at)
  values (p_name, p_city, v_uid, now(), now()) returning id into v_id;
  insert into public.memberships (building_id, user_id, role, status, created_at, updated_at)
  values (v_id, v_uid, 'board', 'active', now(), now());
  perform app.audit(v_id, 'building.create', 'building', v_id);
  return v_id;
end;
$$;

-- Redeems an invite code for the caller. Codes are stored only as sha256.
create or replace function app.redeem_invite(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.current_user_id();
  v_inv public.invites;
  v_mid uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;

  select * into v_inv from public.invites
   where code_hash = encode(public.digest(upper(p_code), 'sha256'), 'hex')
   for update;
  if not found or v_inv.revoked_at is not null or v_inv.expires_at < now()
     or v_inv.used_count >= v_inv.max_uses then
    raise exception 'invalid invite' using errcode = 'P0001';  -- same error for every case
  end if;

  insert into public.memberships (building_id, user_id, role, status, created_at, updated_at)
  values (v_inv.building_id, v_uid, v_inv.role, 'active', now(), now())
  on conflict (building_id, user_id)
    do update set status = 'active', revoked_at = null, updated_at = now()
  returning id into v_mid;

  if v_inv.unit_id is not null then
    insert into public.unit_owners (building_id, membership_id, unit_id, created_at)
    values (v_inv.building_id, v_mid, v_inv.unit_id, now())
    on conflict (membership_id, unit_id) do nothing;
  end if;

  update public.invites set used_count = used_count + 1, updated_at = now() where id = v_inv.id;
  perform app.audit(v_inv.building_id, 'invite.redeem', 'invite', v_inv.id);
  return v_inv.building_id;
end;
$$;

-- ─── 12. AI budget (atomic reservation; ADR 0008) ─────────────────────────
-- Reserves p_est micro-USD against the global month, the building month and
-- the user day in ONE statement; raises 'over_budget' if any counter would
-- exceed its limit. Limits for new periods come from the caller (env config);
-- existing counters keep their stored limit.
create or replace function app.reserve_ai_budget(
  p_building uuid, p_purpose public.ai_purpose, p_model text, p_prompt_version text,
  p_est bigint, p_idempotency_key text,
  p_user_day_limit bigint, p_building_month_limit bigint, p_global_month_limit bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := app.current_user_id();
  v_kind  text := app.current_actor_kind();
  v_day   date := (now() at time zone 'Europe/Prague')::date;
  v_month date := date_trunc('month', now() at time zone 'Europe/Prague')::date;
  v_ids   uuid[];
  v_n     int;
  v_call  uuid;
begin
  if v_kind is null then raise exception 'no context' using errcode = '28000'; end if;
  if v_kind = 'user' and p_building not in (select app.my_building_ids()) then
    raise exception 'not a member' using errcode = '28000';
  end if;
  if p_est <= 0 then raise exception 'estimate must be positive'; end if;

  -- idempotent: same key → same reservation
  select id into v_call from public.ai_calls where idempotency_key = p_idempotency_key;
  if found then return v_call; end if;

  insert into public.budget_counters (scope, building_id, user_id, period_start, limit_micro_usd, created_at, updated_at)
  values ('global_month', null, null, v_month, p_global_month_limit, now(), now()),
         ('building_month', p_building, null, v_month, p_building_month_limit, now(), now())
  on conflict (scope, building_id, user_id, period_start) do nothing;
  -- p_user_day_limit is null for ingestion work: it is charged to the building, not to the uploader
  if v_uid is not null and p_user_day_limit is not null then
    insert into public.budget_counters (scope, building_id, user_id, period_start, limit_micro_usd, created_at, updated_at)
    values ('user_day', null, v_uid, v_day, p_user_day_limit, now(), now())
    on conflict (scope, building_id, user_id, period_start) do nothing;
  end if;

  with targets as (
    select id from public.budget_counters
     where (scope = 'global_month'   and building_id is null and user_id is null and period_start = v_month)
        or (scope = 'building_month' and building_id = p_building and period_start = v_month)
        or (scope = 'user_day' and v_uid is not null and p_user_day_limit is not null
            and user_id = v_uid and period_start = v_day)
  ), upd as (
    update public.budget_counters b
       set reserved_micro_usd = reserved_micro_usd + p_est, updated_at = now()
      from targets t
     where b.id = t.id
       and b.spent_micro_usd + b.reserved_micro_usd + p_est <= b.limit_micro_usd
    returning b.id
  )
  select array_agg(id), count(*) into v_ids, v_n from upd;

  if v_n < (case when v_uid is null or p_user_day_limit is null then 2 else 3 end) then
    raise exception 'over_budget' using errcode = 'P0002';  -- aborts the transaction: no partial reservation
  end if;

  insert into public.ai_calls (building_id, user_id, purpose, model, prompt_version, status,
                               reserved_micro_usd, idempotency_key, request_id, created_at, updated_at)
  values (p_building, v_uid, p_purpose, p_model, p_prompt_version, 'reserved',
          p_est, p_idempotency_key, app.current_context()->>'rid', now(), now())
  returning id into v_call;
  return v_call;
end;
$$;

-- Settles a reservation with actual usage (or releases it with cost 0).
-- Single transition reserved → settled|released, so retries are harmless.
create or replace function app.settle_ai_call(
  p_call uuid, p_cost bigint, p_input int, p_output int, p_cache_read int, p_cache_write int,
  p_latency_ms int, p_stop_reason text, p_refusal_category text, p_released boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.ai_calls; v_day date; v_month date;
begin
  update public.ai_calls
     set status = case when p_released then 'released' else 'settled' end::public.ai_call_status,
         cost_micro_usd = p_cost, input_tokens = p_input, output_tokens = p_output,
         cache_read_tokens = p_cache_read, cache_write_tokens = p_cache_write,
         latency_ms = p_latency_ms, stop_reason = p_stop_reason,
         refusal_category = p_refusal_category, settled_at = now(), updated_at = now()
   where id = p_call and status = 'reserved'
     and (user_id is not distinct from app.current_user_id() or app.current_actor_kind() = 'job')
  returning * into c;
  if not found then return; end if;  -- already settled: idempotent no-op

  v_day   := (c.created_at at time zone 'Europe/Prague')::date;
  v_month := date_trunc('month', c.created_at at time zone 'Europe/Prague')::date;
  update public.budget_counters
     set spent_micro_usd = spent_micro_usd + p_cost,
         reserved_micro_usd = greatest(reserved_micro_usd - c.reserved_micro_usd, 0),
         updated_at = now()
   where (scope = 'global_month'   and building_id is null and user_id is null and period_start = v_month)
      or (scope = 'building_month' and building_id = c.building_id and period_start = v_month)
      or (scope = 'user_day' and user_id = c.user_id and period_start = v_day
          and c.purpose in ('chat', 'draft_reply'));   -- ingestion never reserved a user-day share
end;
$$;

grant execute on function
  app.audit(uuid, text, text, uuid, jsonb),
  app.create_building(text, text),
  app.redeem_invite(text),
  app.reserve_ai_budget(uuid, public.ai_purpose, text, text, bigint, text, bigint, bigint, bigint),
  app.settle_ai_call(uuid, bigint, int, int, int, int, int, text, text, boolean)
to app_user;

-- ─── 13. Maintenance functions (job context only) ──────────────────────────
create or replace function app_private.require_job()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if app.current_actor_kind() is distinct from 'job' then
    raise exception 'job context required' using errcode = '28000';
  end if;
end;
$$;

create or replace function app_private.release_stale_reservations(p_older_than interval default '10 minutes')
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  perform app_private.require_job();
  for r in select id from public.ai_calls
            where status = 'reserved' and created_at < now() - p_older_than
            for update skip locked loop
    perform app.settle_ai_call(r.id, 0, 0, 0, 0, 0, null, 'stale', null, true);
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function app_private.purge_expired_demo_copies()
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform app_private.require_job();
  -- Demo copies reference the template's R2 objects (tpl/...): never delete those.
  -- Files uploaded inside a copy live under b/<copy id>/; the job deletes that
  -- prefix from R2 for each id returned by a preceding select.
  delete from public.buildings
   where demo_expires_at is not null and demo_expires_at < now();
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Clones the demo template into a private copy with three persona users that
-- the caller has just created through Better Auth. Sketch: the full version
-- copies every table with an id map (temp table old_id → new_id).
create or replace function app_private.clone_demo_building(
  p_template uuid, p_chair uuid, p_owner_unit12 uuid, p_owner_unit7 uuid, p_ttl interval default '24 hours')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_new uuid;
begin
  perform app_private.require_job();  -- the demo route calls it with a job context
  if not exists (select 1 from public.buildings where id = p_template and is_demo_template) then
    raise exception 'not a demo template';
  end if;

  insert into public.buildings (name, city, locale, demo_expires_at, created_at, updated_at)
  select name, city, locale, now() + p_ttl, now(), now()
    from public.buildings where id = p_template
  returning id into v_new;

  create temporary table id_map (old_id uuid primary key, new_id uuid not null default gen_random_uuid())
    on commit drop;
  insert into id_map (old_id) select id from public.units     where building_id = p_template;
  insert into id_map (old_id) select id from public.documents where building_id = p_template and deleted_at is null;
  -- … resolutions, contracts, inspections, obligations, announcements

  insert into public.units (id, building_id, label, floor, share_numerator, share_denominator, created_at, updated_at)
  select m.new_id, v_new, u.label, u.floor, u.share_numerator, u.share_denominator, now(), now()
    from public.units u join id_map m on m.old_id = u.id;

  insert into public.memberships (building_id, user_id, role, status, created_at, updated_at) values
    (v_new, p_chair, 'board', 'active', now(), now()),
    (v_new, p_owner_unit12, 'owner', 'active', now(), now()),
    (v_new, p_owner_unit7, 'owner', 'active', now(), now());
  -- unit_owners for units '12' and '7' via id_map …

  -- documents keep the template's file_key (shared, read-only R2 objects)
  insert into public.documents (id, building_id, unit_id, title, doc_type, visibility, published, status,
                                file_key, file_sha256, mime_type, size_bytes, page_count, language,
                                document_date, text_source, content_version, is_synthetic, source_note,
                                created_at, updated_at)
  select dm.new_id, v_new, um.new_id, d.title, d.doc_type, d.visibility, d.published, d.status,
         d.file_key,                       -- shared, read-only template object (file_key is not unique)
         d.file_sha256, d.mime_type, d.size_bytes, d.page_count, d.language,
         d.document_date, d.text_source, d.content_version, d.is_synthetic, d.source_note, now(), now()
    from public.documents d
    join id_map dm on dm.old_id = d.id
    left join id_map um on um.old_id = d.unit_id
   where d.building_id = p_template and d.deleted_at is null;

  -- pages and chunks (with embeddings) — triggers copy visibility from the new documents
  insert into public.chunks (document_id, building_id, visibility, unit_id, published, superseded,
                             ordinal, page_from, page_to, char_start, char_end, heading, text,
                             token_count, content_hash, embedding, created_at, updated_at)
  select dm.new_id, v_new, c.visibility, c.unit_id, c.published, c.superseded,
         c.ordinal, c.page_from, c.page_to, c.char_start, c.char_end, c.heading, c.text,
         c.token_count, c.content_hash, c.embedding, now(), now()
    from public.chunks c join id_map dm on dm.old_id = c.document_id;
  -- … document_pages, extracted_fields, registers, obligations: same pattern

  return v_new;
end;
$$;

grant execute on function
  app_private.release_stale_reservations(interval),
  app_private.purge_expired_demo_copies(),
  app_private.clone_demo_building(uuid, uuid, uuid, uuid, interval)
to app_user;
grant usage on schema app_private to app_user;  -- functions only; no table privileges
-- app_private.settings stays unreadable: no grant on the table.

-- ─── 14. Checks the test suite runs (ADR 0004, T2) ─────────────────────────
-- select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
--  where n.nspname = 'public' and c.relkind = 'r'
--    and not (c.relrowsecurity and c.relforcerowsecurity);          -- must be empty
-- select rolbypassrls from pg_roles where rolname = 'app_user';      -- must be false
-- select count(*) from pg_tables where schemaname = 'public' and tableowner = 'app_user'; -- 0
