-- Inbox (M5, US-13–15): requests gain replies by the board, AI-drafted
-- replies confirmed by a human, read state per member and the board's
-- announcements; deadlines gain an assignee. Every new table has
-- building_id, forced RLS, its policies and grants in this one migration
-- (ADR 0005). Names shown in a thread are snapshots taken by triggers from
-- profiles, so an owner sees who answered without reading anyone's profile
-- and nobody can sign a message with another name.

-- AlterTable
ALTER TABLE "obligations" ADD COLUMN     "assignee_id" UUID;

-- AlterTable
ALTER TABLE "request_messages" ADD COLUMN     "ai_edited" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "author_name" VARCHAR(200) NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "requests" ADD COLUMN     "answer_link" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "author_name" VARCHAR(200) NOT NULL DEFAULT '',
ADD COLUMN     "author_units" VARCHAR(200) NOT NULL DEFAULT '',
ADD COLUMN     "origin_question" VARCHAR(2000);

-- CreateTable
CREATE TABLE "request_reads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_reads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "author_id" UUID,
    "author_name" VARCHAR(200) NOT NULL DEFAULT '',
    "title" VARCHAR(140) NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "valid_until" DATE,
    "published_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "request_reads_user_id_building_id_idx" ON "request_reads"("user_id", "building_id");

-- CreateIndex
CREATE UNIQUE INDEX "request_reads_request_id_user_id_key" ON "request_reads"("request_id", "user_id");

-- CreateIndex
CREATE INDEX "announcements_building_id_published_at_id_idx" ON "announcements"("building_id", "published_at" DESC, "id");

-- AddForeignKey
ALTER TABLE "request_reads" ADD CONSTRAINT "request_reads_building_id_request_id_fkey" FOREIGN KEY ("building_id", "request_id") REFERENCES "requests"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_reads" ADD CONSTRAINT "request_reads_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_reads" ADD CONSTRAINT "request_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "obligations" ADD CONSTRAINT "obligations_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ─── Checks ────────────────────────────────────────────────────────────────
alter table public.requests
  add constraint requests_closed_chk check ((status = 'closed') = (closed_at is not null));
alter table public.request_messages
  add constraint request_messages_ai_chk
    check ((is_board_reply or not ai_drafted) and (ai_drafted or not ai_edited));
alter table public.announcements
  add constraint announcements_title_chk check (length(btrim(title)) > 0),
  add constraint announcements_body_chk check (length(btrim(body)) > 0);

-- ─── updated_at ────────────────────────────────────────────────────────────
create trigger set_updated_at before update on public.request_reads
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.announcements
  for each row execute function app_private.set_updated_at();

-- ─── Author snapshots ──────────────────────────────────────────────────────
-- The name (and, on a request, the units) the author had when writing,
-- always taken from profiles: an insert cannot choose them.
create function app_private.request_author_snapshot()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.author_name := coalesce(
    (select p.display_name from public.profiles p where p.id = new.author_id), '');
  new.author_units := coalesce(
    (select string_agg(u.label, ', ' order by length(u.label), u.label)
       from public.memberships m
       join public.unit_owners uo on uo.membership_id = m.id
       join public.units u on u.id = uo.unit_id
      where m.building_id = new.building_id and m.user_id = new.author_id
        and m.status = 'active'), '');
  return new;
end;
$$;

create function app_private.author_name_snapshot()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.author_name := coalesce(
    (select p.display_name from public.profiles p where p.id = new.author_id), '');
  return new;
end;
$$;

create trigger author_snapshot before insert on public.requests
  for each row execute function app_private.request_author_snapshot();
create trigger author_snapshot before insert on public.request_messages
  for each row execute function app_private.author_name_snapshot();
create trigger author_snapshot before insert on public.announcements
  for each row execute function app_private.author_name_snapshot();

-- ─── Thread activity ───────────────────────────────────────────────────────
-- A new message moves the request's last activity (the inbox order and the
-- unread state), marks the thread read for its sender, and an owner's
-- message reopens an answered or closed request. Status otherwise changes
-- only by the board (policy and column grant below).
create function app_private.request_message_activity()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.requests r
     set last_activity_at = greatest(r.last_activity_at, new.created_at),
         status = (case when new.is_board_reply then r.status else 'open' end)::public.request_status,
         closed_at = case when new.is_board_reply then r.closed_at else null end
   where r.id = new.request_id;
  if new.author_id is not null then
    insert into public.request_reads (building_id, request_id, user_id, read_at)
    values (new.building_id, new.request_id, new.author_id, new.created_at)
    on conflict (request_id, user_id)
      do update set read_at = greatest(public.request_reads.read_at, excluded.read_at);
  end if;
  return null;
end;
$$;

create trigger thread_activity after insert on public.request_messages
  for each row execute function app_private.request_message_activity();

-- ─── RLS ───────────────────────────────────────────────────────────────────
alter table public.request_reads enable row level security;
alter table public.request_reads force row level security;
alter table public.announcements enable row level security;
alter table public.announcements force row level security;

-- Requests: the board answers, changes the status and the category.
create policy requests_update on public.requests for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- A board reply may be drafted by AI (and say whether it was edited); an
-- owner's message never claims either.
drop policy request_messages_insert on public.request_messages;
create policy request_messages_insert on public.request_messages for insert to app_user
  with check (author_id = (select app.current_user_id())
              and request_id in (select r.id from public.requests r)
              and is_board_reply = (building_id in (select app.my_board_building_ids()))
              and (is_board_reply or not ai_drafted));

-- Read state: one's own, on requests one may see (the subquery runs under
-- the requests policy).
create policy request_reads_select on public.request_reads for select to app_user
  using (user_id = (select app.current_user_id())
         and request_id in (select r.id from public.requests r));
create policy request_reads_insert on public.request_reads for insert to app_user
  with check (user_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids())
              and request_id in (select r.id from public.requests r));
create policy request_reads_update on public.request_reads for update to app_user
  using (user_id = (select app.current_user_id()))
  with check (user_id = (select app.current_user_id())
              and request_id in (select r.id from public.requests r));

-- Announcements: every member reads; the board publishes in its own name.
create policy announcements_select on public.announcements for select to app_user
  using (building_id in (select app.my_building_ids()));
create policy announcements_insert on public.announcements for insert to app_user
  with check (building_id in (select app.my_board_building_ids())
              and author_id = (select app.current_user_id()));

-- Deadlines: an assignee is an active board member of the same building.
drop policy obligations_insert on public.obligations;
drop policy obligations_update on public.obligations;
create policy obligations_insert on public.obligations for insert to app_user
  with check (building_id in (select app.my_board_building_ids())
              and (assignee_id is null
                   or assignee_id in (select m.user_id from public.memberships m
                                       where m.building_id = obligations.building_id
                                         and m.role = 'board' and m.status = 'active')));
create policy obligations_update on public.obligations for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids())
              and (assignee_id is null
                   or assignee_id in (select m.user_id from public.memberships m
                                       where m.building_id = obligations.building_id
                                         and m.role = 'board' and m.status = 'active')));

-- ─── Grants (least privilege by use) ───────────────────────────────────────
grant insert (origin_question, answer_link) on public.requests to app_user;
grant update (status, category, closed_at, updated_at) on public.requests to app_user;
grant insert (ai_drafted, ai_edited, updated_at) on public.request_messages to app_user;
grant select on public.request_reads, public.announcements to app_user;
grant insert (building_id, request_id, user_id, read_at, updated_at)
  on public.request_reads to app_user;
grant update (read_at, updated_at) on public.request_reads to app_user;
grant insert (building_id, author_id, title, body, valid_until, updated_at)
  on public.announcements to app_user;
grant update (assignee_id) on public.obligations to app_user;
