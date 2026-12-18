-- Ask and minimal requests (M3, US-10–12): private conversations whose
-- answers cite only passages the asker may see, and the request that
-- "Ask the board" creates (inbox UI, replies and read state in M5). Each
-- table with forced RLS, its policies and least-privilege grants in this one
-- migration (ADR 0005). Retrieval itself needs no new table: it reads
-- chunks under their M2 policies.

CREATE TYPE "message_role" AS ENUM ('user', 'assistant');

CREATE TYPE "message_status" AS ENUM ('complete', 'not_found', 'refused', 'failed');

CREATE TYPE "request_status" AS ENUM ('open', 'answered', 'closed');

CREATE TYPE "request_category" AS ENUM ('question', 'repair', 'complaint', 'other');

CREATE TABLE "conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" VARCHAR(140) NOT NULL,
    "turn_count" SMALLINT NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "message_role" NOT NULL,
    "status" "message_status" NOT NULL DEFAULT 'complete',
    "content" TEXT NOT NULL,
    "citations" JSONB NOT NULL DEFAULT '[]',
    "sources" JSONB NOT NULL DEFAULT '[]',
    "cited_document_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "citations_revoked" BOOLEAN NOT NULL DEFAULT false,
    "idempotency_key" UUID,
    "model" VARCHAR(64),
    "prompt_version" VARCHAR(40),
    "ai_call_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "author_id" UUID,
    "subject" VARCHAR(140) NOT NULL,
    "category" "request_category" NOT NULL DEFAULT 'question',
    "status" "request_status" NOT NULL DEFAULT 'open',
    "from_message_id" UUID,
    "idempotency_key" UUID NOT NULL,
    "last_activity_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "request_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "author_id" UUID,
    "body" VARCHAR(4000) NOT NULL,
    "is_board_reply" BOOLEAN NOT NULL DEFAULT false,
    "ai_drafted" BOOLEAN NOT NULL DEFAULT false,
    "citations" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "conversations_user_id_building_id_last_message_at_idx" ON "conversations"("user_id", "building_id", "last_message_at" DESC);

CREATE UNIQUE INDEX "conversations_building_id_id_key" ON "conversations"("building_id", "id");

CREATE INDEX "messages_conversation_id_created_at_idx" ON "messages"("conversation_id", "created_at");

CREATE INDEX "messages_cited_document_ids_idx" ON "messages" USING GIN ("cited_document_ids");

CREATE UNIQUE INDEX "messages_conversation_id_idempotency_key_key" ON "messages"("conversation_id", "idempotency_key");

CREATE INDEX "requests_building_id_status_last_activity_at_idx" ON "requests"("building_id", "status", "last_activity_at" DESC);

CREATE INDEX "requests_author_id_last_activity_at_idx" ON "requests"("author_id", "last_activity_at" DESC);

CREATE UNIQUE INDEX "requests_building_id_idempotency_key_key" ON "requests"("building_id", "idempotency_key");

CREATE UNIQUE INDEX "requests_building_id_id_key" ON "requests"("building_id", "id");

CREATE INDEX "request_messages_request_id_created_at_idx" ON "request_messages"("request_id", "created_at");

ALTER TABLE "conversations" ADD CONSTRAINT "conversations_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "conversations" ADD CONSTRAINT "conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "messages" ADD CONSTRAINT "messages_building_id_conversation_id_fkey" FOREIGN KEY ("building_id", "conversation_id") REFERENCES "conversations"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "messages" ADD CONSTRAINT "messages_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "messages" ADD CONSTRAINT "messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "messages" ADD CONSTRAINT "messages_ai_call_id_fkey" FOREIGN KEY ("ai_call_id") REFERENCES "ai_calls"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "requests" ADD CONSTRAINT "requests_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "requests" ADD CONSTRAINT "requests_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "request_messages" ADD CONSTRAINT "request_messages_building_id_request_id_fkey" FOREIGN KEY ("building_id", "request_id") REFERENCES "requests"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "request_messages" ADD CONSTRAINT "request_messages_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "request_messages" ADD CONSTRAINT "request_messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── Checks ────────────────────────────────────────────────────────────────
alter table public.conversations
  add constraint conversations_title_chk check (length(btrim(title)) > 0),
  add constraint conversations_turns_chk check (turn_count between 0 and 12);
alter table public.messages
  alter column cited_document_ids set not null,
  add constraint messages_citations_chk check (jsonb_typeof(citations) = 'array'),
  add constraint messages_sources_chk check (jsonb_typeof(sources) = 'array'),
  -- questions carry the idempotency key; answers carry the model
  add constraint messages_role_chk check (role = 'assistant' or (status = 'complete' and ai_call_id is null)),
  add constraint messages_question_chk check (role = 'assistant' or length(content) between 1 and 2000);
alter table public.requests
  add constraint requests_subject_chk check (length(btrim(subject)) > 0);
alter table public.request_messages
  add constraint request_messages_body_chk check (length(btrim(body)) > 0),
  add constraint request_messages_citations_chk check (jsonb_typeof(citations) = 'array');

-- ─── updated_at ────────────────────────────────────────────────────────────
create trigger set_updated_at before update on public.conversations
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.messages
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.requests
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.request_messages
  for each row execute function app_private.set_updated_at();

-- ─── Revoked citations (AC18) ──────────────────────────────────────────────
-- When a document's audience narrows or it is deleted, the answers that
-- cited it are flagged in the same transaction. The flag only says "check":
-- the app re-reads every cited chunk under the reader's RLS and hides the
-- quotes of those the reader can no longer see. Widening (publishing,
-- board → owners) flags nothing new that the check would hide.
create or replace function app_private.propagate_document_visibility()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (new.visibility, new.unit_id, new.published)
     is distinct from (old.visibility, old.unit_id, old.published) then
    update public.document_pages
       set visibility = new.visibility, unit_id = new.unit_id, published = new.published
     where document_id = new.id;
    update public.chunks
       set visibility = new.visibility, unit_id = new.unit_id, published = new.published
     where document_id = new.id;
  end if;
  if (old.published and not new.published)
     or new.visibility is distinct from old.visibility
     or new.unit_id is distinct from old.unit_id
     or (old.deleted_at is null and new.deleted_at is not null) then
    update public.messages
       set citations_revoked = true
     where building_id = new.building_id
       and cited_document_ids @> array[new.id]
       and not citations_revoked;
  end if;
  return new;
end;
$$;

drop trigger propagate_visibility on public.documents;
create trigger propagate_visibility
  after update of visibility, unit_id, published, deleted_at on public.documents
  for each row execute function app_private.propagate_document_visibility();

-- ─── RLS ───────────────────────────────────────────────────────────────────
alter table public.conversations enable row level security;
alter table public.conversations force row level security;
alter table public.messages enable row level security;
alter table public.messages force row level security;
alter table public.requests enable row level security;
alter table public.requests force row level security;
alter table public.request_messages enable row level security;
alter table public.request_messages force row level security;

-- Conversations and messages are private to their user, in a building the
-- user is still a member of: the board cannot read owners' chats, and a
-- removed member loses her history with her membership (ADR 0004 § 6).
create policy conversations_select on public.conversations for select to app_user
  using (user_id = (select app.current_user_id())
         and building_id in (select app.my_building_ids()));
create policy conversations_insert on public.conversations for insert to app_user
  with check (user_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids()));
create policy conversations_update on public.conversations for update to app_user
  using (user_id = (select app.current_user_id())
         and building_id in (select app.my_building_ids()))
  with check (user_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids()));

create policy messages_select on public.messages for select to app_user
  using (user_id = (select app.current_user_id())
         and building_id in (select app.my_building_ids()));
-- A message joins one of the caller's own conversations; an answer may
-- point only at the caller's own ledger row.
create policy messages_insert on public.messages for insert to app_user
  with check (user_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids())
              and conversation_id in (select c.id from public.conversations c)
              and (ai_call_id is null
                   or ai_call_id in (select a.id from public.ai_calls a
                                      where a.user_id = (select app.current_user_id()))));

-- Requests: the author and the board. Members open them; the board's
-- status changes and replies arrive in M5 with their grants.
create policy requests_select on public.requests for select to app_user
  using (building_id in (select app.my_board_building_ids())
         or (author_id = (select app.current_user_id())
             and building_id in (select app.my_building_ids())));
create policy requests_insert on public.requests for insert to app_user
  with check (author_id = (select app.current_user_id())
              and building_id in (select app.my_building_ids())
              and status = 'open' and closed_at is null);

-- Whoever may see the request sees its thread (RLS of requests applies in
-- the subquery); a board reply is labelled as one, never forged.
create policy request_messages_select on public.request_messages for select to app_user
  using (request_id in (select r.id from public.requests r));
create policy request_messages_insert on public.request_messages for insert to app_user
  with check (author_id = (select app.current_user_id())
              and request_id in (select r.id from public.requests r)
              and is_board_reply = (building_id in (select app.my_board_building_ids()))
              and not ai_drafted);

-- ─── Grants (least privilege by use) ───────────────────────────────────────
grant select on public.conversations, public.messages, public.requests, public.request_messages
  to app_user;
grant insert (id, building_id, user_id, title, turn_count, last_message_at)
  on public.conversations to app_user;
grant update (title, turn_count, last_message_at, updated_at) on public.conversations to app_user;
grant insert (conversation_id, building_id, user_id, role, status, content, citations, sources,
              cited_document_ids, idempotency_key, model, prompt_version, ai_call_id)
  on public.messages to app_user;
grant insert (id, building_id, author_id, subject, category, status, from_message_id,
              idempotency_key)
  on public.requests to app_user;
grant insert (request_id, building_id, author_id, body, is_board_reply, citations)
  on public.request_messages to app_user;

-- ─── Budget reservation inside a request's transaction (M3.2) ──────────────
-- app.reserve_ai_budget raises 'over_budget', which aborts the transaction.
-- The chat reserves inside the transaction that also stores the question,
-- so this wrapper turns that one error into NULL: the exception block is a
-- subtransaction, so a refused reservation leaves no partial counter update.
create function app.try_reserve_ai_budget(
  p_building uuid, p_purpose public.ai_purpose, p_model text, p_prompt_version text,
  p_est bigint, p_idempotency_key text,
  p_user_day_limit bigint, p_building_month_limit bigint, p_global_month_limit bigint)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_hint text;
begin
  return app.reserve_ai_budget(p_building, p_purpose, p_model, p_prompt_version, p_est,
                               p_idempotency_key, p_user_day_limit, p_building_month_limit,
                               p_global_month_limit);
exception when raise_exception then
  get stacked diagnostics v_hint = pg_exception_hint;
  if v_hint = 'over_budget' then
    return null;
  end if;
  raise;
end;
$$;

grant execute on function
  app.try_reserve_ai_budget(uuid, public.ai_purpose, text, text, bigint, text, bigint, bigint, bigint)
to app_user;
