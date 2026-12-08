-- Buildings, units, members, invites and the audit trail (US-01–03), each
-- table with forced RLS, its policies and least-privilege grants in this one
-- migration (ADR 0005). Policies trust only the user id from the signed
-- context; membership, role and unit ownership are looked up here
-- (ADR 0004). Writes that need more than RLS can express (creating a
-- building, redeeming an invite, auditing) go through security-definer
-- functions that check the context themselves.

-- ─── Enums ─────────────────────────────────────────────────────────────────
CREATE TYPE "member_role" AS ENUM ('board', 'owner');
CREATE TYPE "membership_status" AS ENUM ('active', 'revoked');
CREATE TYPE "actor_kind" AS ENUM ('user', 'mcp', 'job');

-- ─── Tables ────────────────────────────────────────────────────────────────
CREATE TABLE "profiles" (
    "id" UUID NOT NULL,
    "display_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "buildings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(120) NOT NULL,
    "street" VARCHAR(120),
    "city" VARCHAR(80),
    "postal_code" VARCHAR(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "buildings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "units" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "label" VARCHAR(20) NOT NULL,
    "floor" SMALLINT,
    "share_numerator" INTEGER NOT NULL,
    "share_denominator" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "units_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "member_role" NOT NULL,
    "status" "membership_status" NOT NULL DEFAULT 'active',
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "unit_owners" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "unit_owners_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invites" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "unit_id" UUID,
    "role" "member_role" NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "max_uses" SMALLINT NOT NULL DEFAULT 1,
    "used_count" SMALLINT NOT NULL DEFAULT 0,
    "revoked_at" TIMESTAMPTZ(6),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invites_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit_log" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "actor_kind" "actor_kind" NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "target_type" VARCHAR(32),
    "target_id" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "request_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- ─── Indexes ───────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX "units_building_id_label_key" ON "units"("building_id", "label");
CREATE UNIQUE INDEX "units_building_id_id_key" ON "units"("building_id", "id");
CREATE UNIQUE INDEX "memberships_building_id_user_id_key" ON "memberships"("building_id", "user_id");
CREATE UNIQUE INDEX "memberships_building_id_id_key" ON "memberships"("building_id", "id");
CREATE INDEX "unit_owners_building_id_unit_id_idx" ON "unit_owners"("building_id", "unit_id");
CREATE UNIQUE INDEX "unit_owners_membership_id_unit_id_key" ON "unit_owners"("membership_id", "unit_id");
CREATE UNIQUE INDEX "invites_code_hash_key" ON "invites"("code_hash");
CREATE INDEX "invites_building_id_created_at_idx" ON "invites"("building_id", "created_at" DESC);
CREATE INDEX "audit_log_building_id_created_at_idx" ON "audit_log"("building_id", "created_at" DESC);

-- The RLS helpers look up a user's active memberships on every statement.
create index memberships_user_active_idx
  on public.memberships (user_id, building_id) where status = 'active';

-- ─── Foreign keys ──────────────────────────────────────────────────────────
-- Composite keys (building_id, …) make it impossible to link a unit or a
-- membership of one building to a row of another.
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "units" ADD CONSTRAINT "units_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "unit_owners" ADD CONSTRAINT "unit_owners_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "unit_owners" ADD CONSTRAINT "unit_owners_building_id_membership_id_fkey" FOREIGN KEY ("building_id", "membership_id") REFERENCES "memberships"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "unit_owners" ADD CONSTRAINT "unit_owners_building_id_unit_id_fkey" FOREIGN KEY ("building_id", "unit_id") REFERENCES "units"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invites" ADD CONSTRAINT "invites_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invites" ADD CONSTRAINT "invites_building_id_unit_id_fkey" FOREIGN KEY ("building_id", "unit_id") REFERENCES "units"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invites" ADD CONSTRAINT "invites_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── Checks ────────────────────────────────────────────────────────────────
alter table public.buildings
  add constraint buildings_name_chk check (length(btrim(name)) > 0);
alter table public.units
  add constraint units_label_chk check (length(btrim(label)) > 0),
  add constraint units_share_chk
    check (share_numerator > 0 and share_denominator > 0 and share_numerator <= share_denominator),
  add constraint units_floor_chk check (floor between -10 and 200);
alter table public.memberships
  add constraint memberships_revoked_chk check ((status = 'revoked') = (revoked_at is not null));
alter table public.invites
  add constraint invites_code_hash_chk check (code_hash ~ '^[0-9a-f]{64}$'),
  add constraint invites_uses_chk check (max_uses between 1 and 5 and used_count between 0 and max_uses),
  add constraint invites_expiry_chk check (expires_at > created_at and expires_at <= created_at + interval '30 days');
alter table public.audit_log
  add constraint audit_log_action_chk check (action ~ '^[a-z_]+\.[a-z_]+$'),
  add constraint audit_log_metadata_chk
    check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 2048);

-- ─── updated_at ────────────────────────────────────────────────────────────
create trigger set_updated_at before update on public.profiles
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.buildings
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.units
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.memberships
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.invites
  for each row execute function app_private.set_updated_at();

-- ─── Membership helpers (set-returning, used as `in (select …)` so the
--     planner evaluates each once per statement) ────────────────────────────
create function app.my_building_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.building_id
    from public.memberships m
   where m.user_id = app.current_user_id()
     and m.status = 'active'
$$;

create function app.my_board_building_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.building_id
    from public.memberships m
   where m.user_id = app.current_user_id()
     and m.status = 'active'
     and m.role = 'board'
$$;

create function app.my_membership_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.id
    from public.memberships m
   where m.user_id = app.current_user_id()
     and m.status = 'active'
$$;

create function app.my_unit_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select uo.unit_id
    from public.unit_owners uo
    join public.memberships m on m.id = uo.membership_id
   where m.user_id = app.current_user_id()
     and m.status = 'active'
$$;

-- Users whose profile a board member may see: everyone who is or was a
-- member of a building they run (the member list shows revoked members too).
create function app.board_visible_user_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.user_id
    from public.memberships m
   where m.building_id in (select app.my_board_building_ids())
$$;

-- ─── RLS ───────────────────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.buildings enable row level security;
alter table public.buildings force row level security;
alter table public.units enable row level security;
alter table public.units force row level security;
alter table public.memberships enable row level security;
alter table public.memberships force row level security;
alter table public.unit_owners enable row level security;
alter table public.unit_owners force row level security;
alter table public.invites enable row level security;
alter table public.invites force row level security;
alter table public.audit_log enable row level security;
alter table public.audit_log force row level security;

-- profiles: your own, and the members of buildings you run.
-- Written only by the trigger on auth_users (no grant to anyone).
create policy profiles_select on public.profiles for select to app_user
  using (id = (select app.current_user_id())
         or id in (select app.board_visible_user_ids()));

-- buildings: members read. Created only by app.create_building().
create policy buildings_select on public.buildings for select to app_user
  using (id in (select app.my_building_ids()));

-- units: members read, the board adds.
create policy units_select on public.units for select to app_user
  using (building_id in (select app.my_building_ids()));
create policy units_insert on public.units for insert to app_user
  with check (building_id in (select app.my_board_building_ids()));

-- memberships: your own rows and, for the board, the whole building. The
-- board changes role and status (column grants below); rows are created only
-- by app.create_building() and app.redeem_invite().
create policy memberships_select on public.memberships for select to app_user
  using (user_id = (select app.current_user_id())
         or building_id in (select app.my_board_building_ids()));
create policy memberships_update on public.memberships for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- unit_owners: your own links and, for the board, the building's. The board
-- removes links when it revokes a member; links are created by redemption.
create policy unit_owners_select on public.unit_owners for select to app_user
  using (membership_id in (select app.my_membership_ids())
         or building_id in (select app.my_board_building_ids()));
create policy unit_owners_delete on public.unit_owners for delete to app_user
  using (building_id in (select app.my_board_building_ids()));

-- invites: board only. Redemption goes through app.redeem_invite().
create policy invites_select on public.invites for select to app_user
  using (building_id in (select app.my_board_building_ids()));
create policy invites_insert on public.invites for insert to app_user
  with check (building_id in (select app.my_board_building_ids())
              and created_by_id = (select app.current_user_id()));
create policy invites_update on public.invites for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- audit_log: the board reads its building's trail; nobody updates or deletes.
create policy audit_log_select on public.audit_log for select to app_user
  using (building_id in (select app.my_board_building_ids()));

-- ─── Grants (least privilege; column grants stop an UPDATE from moving a
--     row to another building or user) ───────────────────────────────────────
grant select on
  public.profiles, public.buildings, public.units, public.memberships,
  public.unit_owners, public.invites, public.audit_log
to app_user;
grant insert on public.units, public.invites to app_user;
grant update (role, status, revoked_at, updated_at) on public.memberships to app_user;
grant update (revoked_at, updated_at) on public.invites to app_user;
grant delete on public.unit_owners to app_user;

-- ─── Never leave a building without an active board member (AC16) ─────────
create function app_private.guard_last_board_member()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'board' and old.status = 'active'
     and (new.role <> 'board' or new.status <> 'active') then
    -- Serialise concurrent demotions in one building.
    perform 1 from public.buildings where id = old.building_id for update;
    if not exists (
      select 1 from public.memberships
       where building_id = old.building_id and id <> old.id
         and role = 'board' and status = 'active') then
      raise exception 'a building needs at least one active board member'
        using errcode = 'P0001', hint = 'last_board_member';
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_last_board before update of role, status on public.memberships
  for each row execute function app_private.guard_last_board_member();

-- ─── Profile on sign-up: Better Auth (auth_svc) writes auth_users, we keep
--     the app's copy of name and e-mail. auth_svc has no grant on profiles. ──
create function app_private.create_profile_for_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, email)
  values (new.id,
          coalesce(nullif(btrim(new.name), ''), split_part(new.email, '@', 1)),
          new.email)
  on conflict (id) do update
    set display_name = excluded.display_name, email = excluded.email;
  return new;
end;
$$;

create trigger create_profile after insert or update of name, email on public.auth_users
  for each row execute function app_private.create_profile_for_user();

-- ─── Audit (append-only) ───────────────────────────────────────────────────
-- Internal writer: actor, kind and request id come from the signed context.
create function app_private.write_audit(
  p_building uuid, p_action text, p_target_type text, p_target_id uuid,
  p_metadata jsonb default '{}')
returns void
language plpgsql security definer set search_path = ''
as $$
declare ctx jsonb := app.current_context();
begin
  if ctx is null then
    raise exception 'no context' using errcode = '28000';
  end if;
  insert into public.audit_log (building_id, actor_user_id, actor_kind, action,
                                target_type, target_id, metadata, request_id)
  values (p_building, app.current_user_id(),
          case when ctx->>'k' = 'job' then 'job'::public.actor_kind
               when ctx ? 'mcp' then 'mcp'::public.actor_kind
               else 'user'::public.actor_kind end,
          p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'),
          left(ctx->>'rid', 64));
end;
$$;

-- For the data layer: a user may record actions only in a building they run.
create function app.audit(
  p_building uuid, p_action text, p_target_type text, p_target_id uuid,
  p_metadata jsonb default '{}')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if app.current_actor_kind() is distinct from 'job'
     and p_building not in (select app.my_board_building_ids()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform app_private.write_audit(p_building, p_action, p_target_type, p_target_id, p_metadata);
end;
$$;

-- ─── Domain functions (user context) ───────────────────────────────────────
-- Creates a building and makes the caller its first board member (US-01).
create function app.create_building(
  p_name text, p_street text default null, p_city text default null,
  p_postal_code text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := app.current_user_id();
  v_id  uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  insert into public.buildings (name, street, city, postal_code, created_by_id)
  values (btrim(p_name), nullif(btrim(p_street), ''), nullif(btrim(p_city), ''),
          nullif(btrim(p_postal_code), ''), v_uid)
  returning id into v_id;
  insert into public.memberships (building_id, user_id, role, status)
  values (v_id, v_uid, 'board', 'active');
  perform app_private.write_audit(v_id, 'building.create', 'building', v_id);
  return v_id;
end;
$$;

-- What a code holder may know before joining: building, unit, role, expiry
-- and whether the invite can still be used. Unknown codes return no row.
-- Codes are stored only as sha256 (threat model TB1, US-02).
create function app.invite_preview(p_code text)
returns table (building_name text, unit_label text, role public.member_role,
               expires_at timestamptz, state text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if app.current_actor_kind() is null then
    raise exception 'no context' using errcode = '28000';
  end if;
  return query
    select b.name::text, u.label::text, i.role, i.expires_at,
           case when i.revoked_at is not null then 'revoked'
                when i.expires_at <= now() then 'expired'
                when i.used_count >= i.max_uses then 'used'
                else 'valid' end
      from public.invites i
      join public.buildings b on b.id = i.building_id
      left join public.units u on u.id = i.unit_id
     where i.code_hash = encode(public.digest(p_code, 'sha256'), 'hex');
end;
$$;

-- Redeems an invite for the caller and returns the building id. Every failure
-- raises the same error, so a guess learns nothing (US-02).
create function app.redeem_invite(p_code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := app.current_user_id();
  v_inv public.invites;
  v_mid uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select * into v_inv from public.invites
   where code_hash = encode(public.digest(p_code, 'sha256'), 'hex')
   for update;
  if not found or v_inv.revoked_at is not null or v_inv.expires_at <= now()
     or v_inv.used_count >= v_inv.max_uses then
    raise exception 'invalid invite' using errcode = 'P0001', hint = 'invalid_invite';
  end if;

  -- An active board member keeps the board role; anyone else takes the
  -- invite's role (a revoked member comes back with the new role only).
  insert into public.memberships as m (building_id, user_id, role, status)
  values (v_inv.building_id, v_uid, v_inv.role, 'active')
  on conflict (building_id, user_id) do update
    set role = case when m.status = 'active' and m.role = 'board'
                    then 'board'::public.member_role else excluded.role end,
        status = 'active',
        revoked_at = null
  returning id into v_mid;

  if v_inv.unit_id is not null then
    insert into public.unit_owners (building_id, membership_id, unit_id)
    values (v_inv.building_id, v_mid, v_inv.unit_id)
    on conflict (membership_id, unit_id) do nothing;
  end if;

  update public.invites set used_count = used_count + 1 where id = v_inv.id;
  perform app_private.write_audit(v_inv.building_id, 'invite.redeem', 'invite', v_inv.id);
  return v_inv.building_id;
end;
$$;

grant execute on function
  app.my_building_ids(), app.my_board_building_ids(), app.my_membership_ids(),
  app.my_unit_ids(), app.board_visible_user_ids(),
  app.audit(uuid, text, text, uuid, jsonb),
  app.create_building(text, text, text, text),
  app.invite_preview(text),
  app.redeem_invite(text)
to app_user;
