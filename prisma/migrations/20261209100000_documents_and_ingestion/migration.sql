-- Document drive and ingestion pipeline (M2, US-04–06): documents and
-- their text layer, retrieval chunks, the ingestion state machine and the AI
-- ledger with atomic budgets. Each table with forced RLS, its policies and
-- least-privilege grants in this one migration (ADR 0005). Children copy the
-- visibility of their document in a trigger and follow every change of it,
-- so policies evaluate a row's own columns (architecture § 5, threat TB2 T).

CREATE TYPE "visibility" AS ENUM ('board', 'owners', 'unit');

CREATE TYPE "doc_type" AS ENUM ('bylaws', 'house_rules', 'assembly_minutes', 'board_minutes', 'contract', 'inspection_report', 'annual_accounts', 'insurance_policy', 'legal_text', 'letter', 'other');

CREATE TYPE "doc_status" AS ENUM ('uploading', 'uploaded', 'processing', 'review', 'ready', 'failed');

CREATE TYPE "text_source" AS ENUM ('pdf_text', 'ai_transcription', 'mixed');

CREATE TYPE "ingest_step_kind" AS ENUM ('text', 'classify', 'chunk_embed', 'extract', 'verify', 'recheck', 'derive');

CREATE TYPE "step_status" AS ENUM ('pending', 'running', 'done', 'failed', 'skipped');

CREATE TYPE "ai_purpose" AS ENUM ('classify', 'transcribe', 'extract', 'recheck', 'chat', 'draft_reply');

CREATE TYPE "ai_call_status" AS ENUM ('reserved', 'settled', 'released', 'failed');

CREATE TYPE "budget_scope" AS ENUM ('global_month', 'building_month', 'user_day');

CREATE TABLE "documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "unit_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "doc_type" "doc_type" NOT NULL DEFAULT 'other',
    "visibility" "visibility" NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "status" "doc_status" NOT NULL DEFAULT 'uploading',
    "file_key" TEXT NOT NULL,
    "file_sha256" CHAR(64) NOT NULL,
    "mime_type" VARCHAR(64) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "page_count" INTEGER,
    "language" VARCHAR(8),
    "document_date" DATE,
    "text_source" "text_source",
    "content_version" INTEGER NOT NULL DEFAULT 1,
    "is_synthetic" BOOLEAN NOT NULL DEFAULT false,
    "source_note" VARCHAR(300),
    "suspicious_content" BOOLEAN NOT NULL DEFAULT false,
    "processing_error" VARCHAR(40),
    "uploaded_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "document_pages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "visibility" "visibility" NOT NULL,
    "unit_id" UUID,
    "published" BOOLEAN NOT NULL,
    "page_no" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "text_source" "text_source" NOT NULL,
    "char_count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_pages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chunks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "visibility" "visibility" NOT NULL,
    "unit_id" UUID,
    "published" BOOLEAN NOT NULL,
    "superseded" BOOLEAN NOT NULL DEFAULT false,
    "ordinal" INTEGER NOT NULL,
    "page_from" INTEGER NOT NULL,
    "page_to" INTEGER NOT NULL,
    "char_start" INTEGER NOT NULL,
    "char_end" INTEGER NOT NULL,
    "heading" TEXT,
    "text" TEXT NOT NULL,
    "token_count" INTEGER NOT NULL,
    "content_hash" CHAR(64) NOT NULL,
    "embedding" halfvec(1024),
    "tsv" tsvector GENERATED ALWAYS AS (
        to_tsvector('public.cs_simple'::regconfig, coalesce("heading", '') || ' ' || "text")) STORED,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chunks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ingest_steps" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "content_version" INTEGER NOT NULL,
    "step" "ingest_step_kind" NOT NULL,
    "status" "step_status" NOT NULL DEFAULT 'pending',
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "run_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(40),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingest_steps_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_calls" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID,
    "user_id" UUID,
    "purpose" "ai_purpose" NOT NULL,
    "model" VARCHAR(64) NOT NULL,
    "prompt_version" VARCHAR(40) NOT NULL,
    "status" "ai_call_status" NOT NULL DEFAULT 'reserved',
    "reserved_micro_usd" BIGINT NOT NULL,
    "cost_micro_usd" BIGINT NOT NULL DEFAULT 0,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_write_tokens" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "stop_reason" VARCHAR(32),
    "refusal_category" VARCHAR(64),
    "idempotency_key" VARCHAR(200) NOT NULL,
    "request_id" VARCHAR(64),
    "settled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_calls_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "budget_counters" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "scope" "budget_scope" NOT NULL,
    "building_id" UUID,
    "user_id" UUID,
    "period_start" DATE NOT NULL,
    "limit_micro_usd" BIGINT NOT NULL,
    "spent_micro_usd" BIGINT NOT NULL DEFAULT 0,
    "reserved_micro_usd" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budget_counters_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "documents_building_id_doc_type_document_date_idx" ON "documents"("building_id", "doc_type", "document_date" DESC);

CREATE INDEX "documents_building_id_status_idx" ON "documents"("building_id", "status");

CREATE INDEX "documents_file_key_idx" ON "documents"("file_key");

CREATE UNIQUE INDEX "documents_building_id_id_key" ON "documents"("building_id", "id");

CREATE INDEX "document_pages_building_id_idx" ON "document_pages"("building_id");

CREATE UNIQUE INDEX "document_pages_document_id_page_no_key" ON "document_pages"("document_id", "page_no");

CREATE INDEX "chunks_building_id_idx" ON "chunks"("building_id");

CREATE UNIQUE INDEX "chunks_document_id_ordinal_key" ON "chunks"("document_id", "ordinal");

CREATE INDEX "ingest_steps_status_updated_at_idx" ON "ingest_steps"("status", "updated_at");

CREATE UNIQUE INDEX "ingest_steps_document_id_content_version_step_key" ON "ingest_steps"("document_id", "content_version", "step");

CREATE UNIQUE INDEX "ai_calls_idempotency_key_key" ON "ai_calls"("idempotency_key");

CREATE INDEX "ai_calls_building_id_created_at_idx" ON "ai_calls"("building_id", "created_at");

CREATE INDEX "ai_calls_user_id_created_at_idx" ON "ai_calls"("user_id", "created_at");

CREATE INDEX "ai_calls_status_created_at_idx" ON "ai_calls"("status", "created_at");

CREATE INDEX "budget_counters_building_id_period_start_idx" ON "budget_counters"("building_id", "period_start");

ALTER TABLE "documents" ADD CONSTRAINT "documents_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "documents" ADD CONSTRAINT "documents_building_id_unit_id_fkey" FOREIGN KEY ("building_id", "unit_id") REFERENCES "units"("building_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "document_pages" ADD CONSTRAINT "document_pages_building_id_document_id_fkey" FOREIGN KEY ("building_id", "document_id") REFERENCES "documents"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "document_pages" ADD CONSTRAINT "document_pages_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "chunks" ADD CONSTRAINT "chunks_building_id_document_id_fkey" FOREIGN KEY ("building_id", "document_id") REFERENCES "documents"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "chunks" ADD CONSTRAINT "chunks_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ingest_steps" ADD CONSTRAINT "ingest_steps_building_id_document_id_fkey" FOREIGN KEY ("building_id", "document_id") REFERENCES "documents"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ingest_steps" ADD CONSTRAINT "ingest_steps_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "budget_counters" ADD CONSTRAINT "budget_counters_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "budget_counters" ADD CONSTRAINT "budget_counters_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── Indexes Prisma cannot express ─────────────────────────────────────────
-- Drive: newest first, keyset (created_at, id), live documents only.
create index documents_drive_live_idx
  on public.documents (building_id, created_at desc, id) where deleted_at is null;
-- Duplicate upload detection (AC8): one live copy of a file per building.
create unique index documents_building_sha_uq
  on public.documents (building_id, file_sha256) where deleted_at is null;
-- Drive search by title (pg_trgm, M2.8).
create index documents_title_trgm_idx
  on public.documents using gin (title gin_trgm_ops);
-- Full-text branch of hybrid retrieval (ADR 0009). No ANN index on the
-- embedding in the MVP: an exact scan within one building (M3).
create index chunks_tsv_gin on public.chunks using gin (tsv);
create unique index budget_counters_period_uq
  on public.budget_counters (scope, building_id, user_id, period_start) nulls not distinct;

-- ─── Checks ────────────────────────────────────────────────────────────────
alter table public.documents
  add constraint documents_unit_visibility_chk check ((visibility = 'unit') = (unit_id is not null)),
  add constraint documents_published_chk check (not published or status in ('review', 'ready')),
  add constraint documents_title_chk check (length(btrim(title)) > 0),
  add constraint documents_mime_chk check (mime_type = 'application/pdf'),
  add constraint documents_size_chk check (size_bytes between 1 and 20971520),
  add constraint documents_pages_chk check (page_count between 1 and 200),
  add constraint documents_sha_chk check (file_sha256 ~ '^[0-9a-f]{64}$'),
  add constraint documents_version_chk check (content_version >= 1),
  -- ids only (ADR 0007); tpl/… are the demo template's shared objects (M7)
  add constraint documents_file_key_chk
    check (file_key ~ '^(b/[0-9a-f-]{36}/d/[0-9a-f-]{36}/v[0-9]+\.pdf|tpl/[a-z0-9/._-]+\.pdf)$'),
  add constraint documents_error_chk check (processing_error ~ '^[a-z_]+$');
alter table public.document_pages
  add constraint document_pages_page_chk check (page_no between 1 and 200),
  add constraint document_pages_chars_chk check (char_count = length(text));
alter table public.chunks
  add constraint chunks_pages_chk check (page_from between 1 and page_to),
  add constraint chunks_offsets_chk check (char_start >= 0 and char_end >= 0 and ordinal >= 0),
  add constraint chunks_hash_chk check (content_hash ~ '^[0-9a-f]{64}$');
alter table public.ingest_steps
  add constraint ingest_steps_attempts_chk check (attempts between 0 and 20),
  add constraint ingest_steps_error_chk check (last_error ~ '^[a-z_]+$');
alter table public.budget_counters
  add constraint budget_counters_nonneg_chk
    check (spent_micro_usd >= 0 and reserved_micro_usd >= 0 and limit_micro_usd >= 0),
  add constraint budget_counters_scope_chk
    check ((scope = 'global_month' and building_id is null and user_id is null)
        or (scope = 'building_month' and building_id is not null and user_id is null)
        or (scope = 'user_day' and building_id is null and user_id is not null));

-- ─── updated_at ────────────────────────────────────────────────────────────
create trigger set_updated_at before update on public.documents
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.document_pages
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.chunks
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.ingest_steps
  for each row execute function app_private.set_updated_at();

-- ─── Denormalised visibility (TB2 T) ───────────────────────────────────────
-- Children take building, visibility, unit and publication from their
-- document on insert: the application cannot give a page or a chunk a laxer
-- visibility than its document.
create function app_private.copy_document_visibility()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare d record;
begin
  select building_id, visibility, unit_id, published
    into d
    from public.documents where id = new.document_id;
  if not found then
    raise exception 'document not found' using errcode = '23503';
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

-- A change of the document's audience reaches every child in the same
-- transaction. Later milestones extend this function with their tables
-- (extracted fields and registers in M4, cited messages in M3).
create function app_private.propagate_document_visibility()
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
  return new;
end;
$$;

create trigger propagate_visibility after update of visibility, unit_id, published on public.documents
  for each row execute function app_private.propagate_document_visibility();

-- ─── RLS ───────────────────────────────────────────────────────────────────
alter table public.documents enable row level security;
alter table public.documents force row level security;
alter table public.document_pages enable row level security;
alter table public.document_pages force row level security;
alter table public.chunks enable row level security;
alter table public.chunks force row level security;
alter table public.ingest_steps enable row level security;
alter table public.ingest_steps force row level security;
alter table public.ai_calls enable row level security;
alter table public.ai_calls force row level security;
alter table public.budget_counters enable row level security;
alter table public.budget_counters force row level security;

-- Visibility predicate V (architecture § 6.1) on documents and their
-- children: the board sees its building; members see published rows for all
-- owners and the letters of their own units. Soft-deleted documents are the
-- board's only.
create policy documents_select on public.documents for select to app_user
  using (
    building_id in (select app.my_board_building_ids())
    or (deleted_at is null and published
        and building_id in (select app.my_building_ids())
        and (visibility = 'owners'
             or (visibility = 'unit' and unit_id in (select app.my_unit_ids()))))
  );
-- The board uploads; a new row starts unpublished and unprocessed.
create policy documents_insert on public.documents for insert to app_user
  with check (building_id in (select app.my_board_building_ids())
              and uploaded_by_id = (select app.current_user_id())
              and status = 'uploading' and not published and content_version = 1);
create policy documents_update on public.documents for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

create policy document_pages_select on public.document_pages for select to app_user
  using (
    building_id in (select app.my_board_building_ids())
    or (published
        and building_id in (select app.my_building_ids())
        and (visibility = 'owners'
             or (visibility = 'unit' and unit_id in (select app.my_unit_ids()))))
  );
create policy document_pages_insert on public.document_pages for insert to app_user
  with check (building_id in (select app.my_board_building_ids()));
create policy document_pages_delete on public.document_pages for delete to app_user
  using (building_id in (select app.my_board_building_ids()));

create policy chunks_select on public.chunks for select to app_user
  using (
    building_id in (select app.my_board_building_ids())
    or (published
        and building_id in (select app.my_building_ids())
        and (visibility = 'owners'
             or (visibility = 'unit' and unit_id in (select app.my_unit_ids()))))
  );
create policy chunks_insert on public.chunks for insert to app_user
  with check (building_id in (select app.my_board_building_ids()));
create policy chunks_delete on public.chunks for delete to app_user
  using (building_id in (select app.my_board_building_ids()));

-- Ingestion state: the board only. The consumer runs each step as the
-- board member who uploaded the document.
create policy ingest_steps_select on public.ingest_steps for select to app_user
  using (building_id in (select app.my_board_building_ids()));
create policy ingest_steps_insert on public.ingest_steps for insert to app_user
  with check (building_id in (select app.my_board_building_ids()));
create policy ingest_steps_update on public.ingest_steps for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- Usage: your own calls; the board sees its building's calls and totals.
-- Rows are written only by the budget functions below.
create policy ai_calls_select on public.ai_calls for select to app_user
  using (user_id = (select app.current_user_id())
         or building_id in (select app.my_board_building_ids()));
create policy budget_counters_select on public.budget_counters for select to app_user
  using ((scope = 'user_day' and user_id = (select app.current_user_id()))
         or (scope = 'building_month' and building_id in (select app.my_board_building_ids())));

-- ─── Grants (least privilege; column grants keep a row in its building and
--     its file) ─────────────────────────────────────────────────────────────
grant select on
  public.documents, public.document_pages, public.chunks, public.ingest_steps,
  public.ai_calls, public.budget_counters
to app_user;
grant insert (building_id, unit_id, title, doc_type, visibility, status, published,
              content_version, file_key, file_sha256, mime_type, size_bytes,
              document_date, is_synthetic, source_note, uploaded_by_id)
  on public.documents to app_user;
grant update (title, doc_type, visibility, unit_id, published, status, page_count,
              language, document_date, text_source, content_version,
              suspicious_content, processing_error, deleted_at, updated_at)
  on public.documents to app_user;
grant insert, delete on public.document_pages, public.chunks to app_user;
grant insert on public.ingest_steps to app_user;
grant update (status, attempts, run_id, started_at, finished_at, last_error, updated_at)
  on public.ingest_steps to app_user;

-- ─── Stuck ingestion steps (M2.3, job context only) ────────────────────────
-- Steps whose message was lost (pending too long) or whose consumer died
-- (running too long), for the reclaim job to re-send. Returns the uploader,
-- as whom the step runs.
create function app.stale_ingest_steps(
  p_pending_for interval, p_running_for interval, p_max_attempts int, p_limit int)
returns table (document_id uuid, building_id uuid, content_version int,
               step public.ingest_step_kind, actor_user_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if app.current_actor_kind() is distinct from 'job' then
    raise exception 'job context required' using errcode = '42501';
  end if;
  return query
    select s.document_id, s.building_id, s.content_version, s.step, d.uploaded_by_id
      from public.ingest_steps s
      join public.documents d on d.id = s.document_id
     where d.deleted_at is null
       and d.uploaded_by_id is not null
       and s.content_version = d.content_version
       and s.attempts < p_max_attempts
       and ((s.status = 'pending' and s.updated_at < now() - p_pending_for)
         or (s.status = 'running' and s.started_at < now() - p_running_for))
     order by s.updated_at
     limit p_limit;
end;
$$;

-- ─── AI budget (ADR 0008): atomic reservation per call ─────────────────────
-- Reserves p_est micro-USD against the global month, the building month and
-- (for chat and drafts) the caller's day in ONE statement; raises with hint
-- 'over_budget' if any counter would exceed its limit, which aborts the
-- transaction, so there is never a partial reservation. Limits for new
-- periods come from the caller (env); existing counters keep theirs.
-- The same idempotency key returns the same reservation.
create function app.reserve_ai_budget(
  p_building uuid, p_purpose public.ai_purpose, p_model text, p_prompt_version text,
  p_est bigint, p_idempotency_key text,
  p_user_day_limit bigint, p_building_month_limit bigint, p_global_month_limit bigint)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid   uuid := app.current_user_id();
  v_kind  text := app.current_actor_kind();
  v_day   date := (now() at time zone 'Europe/Prague')::date;
  v_month date := date_trunc('month', now() at time zone 'Europe/Prague')::date;
  v_daily boolean := v_uid is not null and p_user_day_limit is not null;
  v_n     int;
  v_call  uuid;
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

  select id into v_call from public.ai_calls where idempotency_key = p_idempotency_key;
  if found then
    return v_call;
  end if;

  insert into public.budget_counters (scope, building_id, user_id, period_start, limit_micro_usd)
  values ('global_month', null, null, v_month, p_global_month_limit),
         ('building_month', p_building, null, v_month, p_building_month_limit)
  on conflict (scope, building_id, user_id, period_start) do nothing;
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
         or (v_daily and b.scope = 'user_day' and b.user_id = v_uid and b.period_start = v_day))
       and b.spent_micro_usd + b.reserved_micro_usd + p_est <= b.limit_micro_usd
    returning b.id
  )
  select count(*) into v_n from upd;

  if v_n < (case when v_daily then 3 else 2 end) then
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

-- Settles a reservation with the actual usage, or releases it at cost 0. A
-- single transition reserved → settled | released, so a retry is a no-op.
-- Only the caller who reserved (or a job) may settle.
create function app.settle_ai_call(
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
     and (user_id is not distinct from app.current_user_id()
          or app.current_actor_kind() = 'job')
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
      or (scope = 'building_month' and building_id = c.building_id and period_start = v_month)
      or (scope = 'user_day' and user_id = c.user_id and period_start = v_day
          and c.purpose in ('chat', 'draft_reply'));  -- ingestion never reserved a day share
end;
$$;

-- Releases reservations a crashed call never settled (cron, job context only).
create function app.release_stale_ai_reservations(p_older_than interval)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  n int := 0;
begin
  if app.current_actor_kind() is distinct from 'job' then
    raise exception 'job context required' using errcode = '42501';
  end if;
  for r in select id from public.ai_calls
            where status = 'reserved' and created_at < now() - p_older_than
            for update skip locked loop
    perform app.settle_ai_call(r.id, 0, 0, 0, 0, 0, null, 'stale', null, true);
    n := n + 1;
  end loop;
  return n;
end;
$$;

grant execute on function
  app.stale_ingest_steps(interval, interval, int, int),
  app.reserve_ai_budget(uuid, public.ai_purpose, text, text, bigint, text, bigint, bigint, bigint),
  app.settle_ai_call(uuid, bigint, int, int, int, int, int, text, text, boolean),
  app.release_stale_ai_reservations(interval)
to app_user;
