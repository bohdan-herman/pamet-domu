-- MCP server (M6, ADR 0010, US-16): a member's grants to external
-- assistants, and announcement drafts an assistant may leave for the board.
-- mcp_connections has building_id, forced RLS, its policies and grants in
-- this one migration (ADR 0005). A row is written by the consent screen,
-- read and counted on every /mcp call (the token is refused without an
-- active row), and revoked from Settings → Connected assistants. Rows are
-- private to the member; nobody deletes them (revocation is a timestamp).
-- The OAuth tokens themselves stay in auth_oauth_* (auth_svc only).

-- CreateEnum
CREATE TYPE "announcement_status" AS ENUM ('draft', 'published');

-- AlterTable
ALTER TABLE "announcements" ADD COLUMN     "status" "announcement_status" NOT NULL DEFAULT 'published';

-- CreateTable
CREATE TABLE "mcp_connections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "client_id" VARCHAR(2048) NOT NULL,
    "client_name" VARCHAR(200) NOT NULL DEFAULT '',
    "scopes" TEXT[],
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(3),
    "call_day" DATE,
    "day_calls" INTEGER NOT NULL DEFAULT 0,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_connections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mcp_connections_building_id_idx" ON "mcp_connections"("building_id");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_connections_user_id_building_id_client_id_key" ON "mcp_connections"("user_id", "building_id", "client_id");

-- AddForeignKey
ALTER TABLE "mcp_connections" ADD CONSTRAINT "mcp_connections_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mcp_connections" ADD CONSTRAINT "mcp_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─── Checks ────────────────────────────────────────────────────────────────
alter table public.mcp_connections
  add constraint mcp_connections_scopes_chk check (scopes is not null and cardinality(scopes) > 0),
  add constraint mcp_connections_calls_chk check (day_calls >= 0),
  add constraint mcp_connections_client_chk check (length(btrim(client_id)) > 0);

-- ─── updated_at ────────────────────────────────────────────────────────────
create trigger set_updated_at before update on public.mcp_connections
  for each row execute function app_private.set_updated_at();

-- ─── Announcements: drafts ─────────────────────────────────────────────────
-- A draft is seen by the board only. Publishing a draft makes the
-- publishing board member its author, so the name snapshot follows the
-- author on update too.
drop trigger author_snapshot on public.announcements;
create trigger author_snapshot before insert or update of author_id on public.announcements
  for each row execute function app_private.author_name_snapshot();

-- ─── RLS ───────────────────────────────────────────────────────────────────
alter table public.mcp_connections enable row level security;
alter table public.mcp_connections force row level security;

-- Connections: one's own. A new or renewed grant needs a live membership in
-- the building; revoking (and counting calls) does not.
create policy mcp_connections_select on public.mcp_connections for select to app_user
  using (user_id = (select app.current_user_id()));
create policy mcp_connections_insert on public.mcp_connections for insert to app_user
  with check (user_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids()));
create policy mcp_connections_update on public.mcp_connections for update to app_user
  using (user_id = (select app.current_user_id()))
  with check (user_id = (select app.current_user_id())
              and (revoked_at is not null or building_id in (select app.my_building_ids())));

-- Announcements: members read the published ones, the board drafts too; the
-- board publishes (in its own name) or discards a draft; a published
-- announcement is never changed or deleted.
drop policy announcements_select on public.announcements;
create policy announcements_select on public.announcements for select to app_user
  using (building_id in (select app.my_board_building_ids())
         or (status = 'published' and building_id in (select app.my_building_ids())));
create policy announcements_update on public.announcements for update to app_user
  using (status = 'draft' and building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids())
              and author_id = (select app.current_user_id()));
create policy announcements_delete on public.announcements for delete to app_user
  using (status = 'draft' and building_id in (select app.my_board_building_ids()));

-- ─── Audit: what an assistant did ──────────────────────────────────────────
-- The board writes its building's trail (unchanged). A call through MCP
-- (the signed context carries `mcp`) may also record an owner's new request
-- in a building the caller belongs to: actor_kind = 'mcp' (threat model TB5 R).
create or replace function app.audit(
  p_building uuid, p_action text, p_target_type text, p_target_id uuid,
  p_metadata jsonb default '{}')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if app.current_actor_kind() is distinct from 'job'
     and p_building not in (select app.my_board_building_ids())
     and not (p_action = 'request.create'
              and app.current_context() ? 'mcp'
              and p_building in (select app.my_building_ids())) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform app_private.write_audit(p_building, p_action, p_target_type, p_target_id, p_metadata);
end;
$$;

-- ─── Grants (least privilege by use) ───────────────────────────────────────
grant select on public.mcp_connections to app_user;
grant insert (building_id, user_id, client_id, client_name, scopes, granted_at, updated_at)
  on public.mcp_connections to app_user;
grant update (client_name, scopes, granted_at, revoked_at, last_used_at, call_day, day_calls,
              updated_at)
  on public.mcp_connections to app_user;
grant insert (status) on public.announcements to app_user;
grant update (status, title, body, valid_until, published_at, author_id, updated_at)
  on public.announcements to app_user;
grant delete on public.announcements to app_user;
