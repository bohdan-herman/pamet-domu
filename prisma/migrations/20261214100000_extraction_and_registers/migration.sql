-- Verified extraction, registers and deadlines (M4, US-07–09): extracted
-- fields with their evidence, the resolutions log, the contracts register,
-- the inspections register, deadlines (obligations) and the Message Batches
-- items of extraction. Each table with forced RLS, its policies and grants
-- in this one migration (ADR 0005). Resolutions and inspections copy the
-- visibility of their document (architecture § 5, threat TB2 T); extracted
-- fields, contracts and batch items are the board's only.

CREATE TYPE "verification_status" AS ENUM ('verified_exact', 'verified_normalized', 'verified_relocated', 'verified_by_citation', 'unverified', 'edited_by_board');

CREATE TYPE "review_status" AS ENUM ('pending', 'confirmed', 'rejected');

CREATE TYPE "entity_type" AS ENUM ('document', 'resolution', 'contract', 'inspection', 'obligation');

CREATE TYPE "rule_topic" AS ENUM ('pets', 'ac_units_and_facade', 'short_term_rental', 'noise_and_quiet_hours', 'smoking', 'bicycles_and_storage', 'common_areas_use', 'renovations_and_alterations', 'windows_and_balconies', 'contributions_and_repair_fund', 'parking', 'waste', 'keys_and_access', 'insurance', 'governance', 'other');

CREATE TYPE "resolution_outcome" AS ENUM ('adopted', 'rejected', 'unknown');

CREATE TYPE "price_period" AS ENUM ('one_off', 'monthly', 'quarterly', 'yearly');

CREATE TYPE "equipment" AS ENUM ('gas', 'lift', 'electrical', 'lightning_protection', 'chimney', 'fire_extinguishers', 'fire_hydrants', 'other');

CREATE TYPE "inspection_result" AS ENUM ('pass', 'pass_with_defects', 'fail', 'unknown');

CREATE TYPE "obligation_source" AS ENUM ('inspection_due', 'defect_fix', 'contract_notice', 'contract_end', 'resolution_task', 'manual');

CREATE TYPE "obligation_status" AS ENUM ('open', 'done', 'dismissed');

CREATE TYPE "batch_item_status" AS ENUM ('queued', 'submitted', 'done', 'failed');

CREATE TABLE "extracted_fields" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "entity_type" "entity_type" NOT NULL,
    "entity_key" VARCHAR(60) NOT NULL,
    "ordinal" SMALLINT NOT NULL,
    "field_key" VARCHAR(40) NOT NULL,
    "value_json" JSONB NOT NULL,
    "original_value_json" JSONB,
    "quote" VARCHAR(600),
    "page_no" INTEGER,
    "char_start" INTEGER,
    "char_end" INTEGER,
    "verification" "verification_status" NOT NULL,
    "verify_detail" VARCHAR(40) NOT NULL,
    "review_status" "review_status" NOT NULL DEFAULT 'pending',
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "ai_call_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extracted_fields_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "resolutions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "visibility" "visibility" NOT NULL,
    "unit_id" UUID,
    "published" BOOLEAN NOT NULL,
    "entity_key" VARCHAR(60) NOT NULL,
    "meeting_date" DATE,
    "number" VARCHAR(20) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "text" VARCHAR(600) NOT NULL,
    "outcome" "resolution_outcome" NOT NULL DEFAULT 'unknown',
    "votes_for" INTEGER,
    "votes_against" INTEGER,
    "votes_abstain" INTEGER,
    "total_votes" INTEGER,
    "present_share" DECIMAL(7,6),
    "topic" "rule_topic" NOT NULL DEFAULT 'other',
    "superseded_by_id" UUID,
    "supersession_checked" BOOLEAN NOT NULL DEFAULT false,
    "source_page" INTEGER,
    "char_start" INTEGER,
    "char_end" INTEGER,
    "review_status" "review_status" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resolutions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "contracts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "entity_key" VARCHAR(60) NOT NULL,
    "counterparty_name" VARCHAR(200) NOT NULL,
    "counterparty_ico" CHAR(8),
    "subject" VARCHAR(200),
    "signed_on" DATE,
    "price_minor" BIGINT,
    "currency" CHAR(3) NOT NULL DEFAULT 'CZK',
    "price_period" "price_period",
    "vat_included" BOOLEAN,
    "start_date" DATE,
    "end_date" DATE,
    "notice_period_amount" SMALLINT,
    "notice_period_unit" VARCHAR(6),
    "auto_renewal" BOOLEAN,
    "next_notice_on" DATE,
    "source_page" INTEGER,
    "char_start" INTEGER,
    "char_end" INTEGER,
    "review_status" "review_status" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inspections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "visibility" "visibility" NOT NULL,
    "unit_id" UUID,
    "published" BOOLEAN NOT NULL,
    "entity_key" VARCHAR(60) NOT NULL,
    "equipment" "equipment" NOT NULL,
    "performed_on" DATE NOT NULL,
    "result" "inspection_result" NOT NULL DEFAULT 'unknown',
    "next_due_on" DATE,
    "inspector_name" VARCHAR(120),
    "defects_count" SMALLINT NOT NULL DEFAULT 0,
    "source_page" INTEGER,
    "char_start" INTEGER,
    "char_end" INTEGER,
    "review_status" "review_status" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspections_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "obligations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "document_id" UUID,
    "entity_key" VARCHAR(80),
    "source" "obligation_source" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "detail" VARCHAR(600),
    "due_on" DATE NOT NULL,
    "status" "obligation_status" NOT NULL DEFAULT 'open',
    "visibility" "visibility" NOT NULL DEFAULT 'board',
    "review_status" "review_status" NOT NULL DEFAULT 'pending',
    "page_no" INTEGER,
    "completed_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "obligations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "batch_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "building_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "content_version" INTEGER NOT NULL,
    "ai_call_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "batch_id" VARCHAR(100),
    "status" "batch_item_status" NOT NULL DEFAULT 'queued',
    "last_error" VARCHAR(40),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batch_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "extracted_fields_building_id_review_status_created_at_idx" ON "extracted_fields"("building_id", "review_status", "created_at");

CREATE UNIQUE INDEX "extracted_fields_document_id_entity_key_field_key_key" ON "extracted_fields"("document_id", "entity_key", "field_key");

CREATE INDEX "resolutions_building_id_topic_meeting_date_idx" ON "resolutions"("building_id", "topic", "meeting_date" DESC);

CREATE UNIQUE INDEX "resolutions_document_id_entity_key_key" ON "resolutions"("document_id", "entity_key");

CREATE INDEX "contracts_building_id_next_notice_on_idx" ON "contracts"("building_id", "next_notice_on");

CREATE UNIQUE INDEX "contracts_document_id_entity_key_key" ON "contracts"("document_id", "entity_key");

CREATE INDEX "inspections_building_id_equipment_performed_on_idx" ON "inspections"("building_id", "equipment", "performed_on" DESC);

CREATE UNIQUE INDEX "inspections_document_id_entity_key_key" ON "inspections"("document_id", "entity_key");

CREATE INDEX "obligations_building_id_status_due_on_idx" ON "obligations"("building_id", "status", "due_on");

CREATE UNIQUE INDEX "batch_items_ai_call_id_key" ON "batch_items"("ai_call_id");

CREATE INDEX "batch_items_status_created_at_idx" ON "batch_items"("status", "created_at");

CREATE UNIQUE INDEX "batch_items_document_id_content_version_key" ON "batch_items"("document_id", "content_version");

ALTER TABLE "extracted_fields" ADD CONSTRAINT "extracted_fields_building_id_document_id_fkey" FOREIGN KEY ("building_id", "document_id") REFERENCES "documents"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "extracted_fields" ADD CONSTRAINT "extracted_fields_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "resolutions" ADD CONSTRAINT "resolutions_building_id_document_id_fkey" FOREIGN KEY ("building_id", "document_id") REFERENCES "documents"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "resolutions" ADD CONSTRAINT "resolutions_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "resolutions" ADD CONSTRAINT "resolutions_superseded_by_id_fkey" FOREIGN KEY ("superseded_by_id") REFERENCES "resolutions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "contracts" ADD CONSTRAINT "contracts_building_id_document_id_fkey" FOREIGN KEY ("building_id", "document_id") REFERENCES "documents"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "contracts" ADD CONSTRAINT "contracts_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "inspections" ADD CONSTRAINT "inspections_building_id_document_id_fkey" FOREIGN KEY ("building_id", "document_id") REFERENCES "documents"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "inspections" ADD CONSTRAINT "inspections_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "obligations" ADD CONSTRAINT "obligations_building_id_document_id_fkey" FOREIGN KEY ("building_id", "document_id") REFERENCES "documents"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "obligations" ADD CONSTRAINT "obligations_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "batch_items" ADD CONSTRAINT "batch_items_building_id_document_id_fkey" FOREIGN KEY ("building_id", "document_id") REFERENCES "documents"("building_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "batch_items" ADD CONSTRAINT "batch_items_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── Indexes Prisma cannot express ─────────────────────────────────────────
-- One derived deadline per document entity; manual items have no document.
create unique index obligations_document_entity_uq
  on public.obligations (document_id, entity_key) where document_id is not null;
-- Supersession proposals: earlier adopted, confirmed resolutions of a topic.
create index resolutions_live_topic_idx
  on public.resolutions (building_id, topic, meeting_date desc)
  where superseded_by_id is null and review_status = 'confirmed';

-- ─── Checks ────────────────────────────────────────────────────────────────
alter table public.extracted_fields
  add constraint extracted_fields_field_key_chk check (field_key ~ '^[a-z]+\.[a-z_]+$'),
  add constraint extracted_fields_entity_key_chk
    check (entity_key ~ '^[a-z]+(:[A-Za-z0-9/._#-]{1,40})?$'),
  add constraint extracted_fields_detail_chk check (verify_detail ~ '^[a-z_]+$'),
  add constraint extracted_fields_page_chk check (page_no between 1 and 200),
  add constraint extracted_fields_offsets_chk
    check ((char_start is null) = (char_end is null) and char_start >= 0 and char_end >= char_start),
  add constraint extracted_fields_ordinal_chk check (ordinal >= 0),
  add constraint extracted_fields_reviewed_chk
    check ((review_status = 'pending') = (reviewed_at is null));
alter table public.resolutions
  add constraint resolutions_votes_chk
    check (coalesce(votes_for, 0) >= 0 and coalesce(votes_against, 0) >= 0
           and coalesce(votes_abstain, 0) >= 0 and coalesce(total_votes, 1) > 0),
  add constraint resolutions_present_chk check (present_share between 0 and 1),
  add constraint resolutions_not_self_chk check (superseded_by_id <> id),
  add constraint resolutions_text_chk check (length(btrim(text)) > 0 and length(btrim(number)) > 0);
alter table public.contracts
  add constraint contracts_ico_chk check (counterparty_ico ~ '^[0-9]{8}$'),
  add constraint contracts_currency_chk check (currency ~ '^[A-Z]{3}$'),
  add constraint contracts_price_chk check (price_minor >= 0),
  add constraint contracts_notice_chk
    check ((notice_period_amount is null) = (notice_period_unit is null)
           and notice_period_amount between 1 and 120
           and notice_period_unit in ('days', 'months', 'years')),
  add constraint contracts_term_chk check (end_date is null or start_date is null or end_date >= start_date);
alter table public.inspections
  add constraint inspections_defects_chk check (defects_count between 0 and 100);
alter table public.obligations
  add constraint obligations_visibility_chk check (visibility in ('board', 'owners')),
  add constraint obligations_origin_chk
    check ((source = 'manual') = (document_id is null)
           and (document_id is null) = (entity_key is null)),
  add constraint obligations_title_chk check (length(btrim(title)) > 0),
  add constraint obligations_completed_chk check ((status = 'done') = (completed_at is not null));
alter table public.batch_items
  add constraint batch_items_error_chk check (last_error ~ '^[a-z_]+$'),
  add constraint batch_items_batch_chk check ((status = 'queued') = (batch_id is null));

-- ─── updated_at ────────────────────────────────────────────────────────────
create trigger set_updated_at before update on public.extracted_fields
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.resolutions
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.contracts
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.inspections
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.obligations
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.batch_items
  for each row execute function app_private.set_updated_at();

-- ─── Denormalised visibility (TB2 T) ───────────────────────────────────────
create trigger copy_visibility before insert or update of document_id on public.resolutions
  for each row execute function app_private.copy_document_visibility();
create trigger copy_visibility before insert or update of document_id on public.inspections
  for each row execute function app_private.copy_document_visibility();

-- The M3 version plus the two registers that follow their document.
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
    update public.resolutions
       set visibility = new.visibility, unit_id = new.unit_id, published = new.published
     where document_id = new.id;
    update public.inspections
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

-- ─── RLS ───────────────────────────────────────────────────────────────────
alter table public.extracted_fields enable row level security;
alter table public.extracted_fields force row level security;
alter table public.resolutions enable row level security;
alter table public.resolutions force row level security;
alter table public.contracts enable row level security;
alter table public.contracts force row level security;
alter table public.inspections enable row level security;
alter table public.inspections force row level security;
alter table public.obligations enable row level security;
alter table public.obligations force row level security;
alter table public.batch_items enable row level security;
alter table public.batch_items force row level security;

-- Extracted fields: the board reviews them; owners never see raw fields,
-- only confirmed register rows. A review names its reviewer truthfully.
create policy extracted_fields_select on public.extracted_fields for select to app_user
  using (building_id in (select app.my_board_building_ids()));
create policy extracted_fields_insert on public.extracted_fields for insert to app_user
  with check (building_id in (select app.my_board_building_ids()) and reviewed_by_id is null);
create policy extracted_fields_update on public.extracted_fields for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids())
              and (reviewed_by_id is null or reviewed_by_id = (select app.current_user_id())));
create policy extracted_fields_delete on public.extracted_fields for delete to app_user
  using (building_id in (select app.my_board_building_ids()));

-- Resolutions and inspections: V (architecture § 6.1) on the row's own
-- columns, and members see only what the board has confirmed.
create policy resolutions_select on public.resolutions for select to app_user
  using (
    building_id in (select app.my_board_building_ids())
    or (published and review_status = 'confirmed'
        and building_id in (select app.my_building_ids())
        and (visibility = 'owners'
             or (visibility = 'unit' and unit_id in (select app.my_unit_ids()))))
  );
create policy resolutions_insert on public.resolutions for insert to app_user
  with check (building_id in (select app.my_board_building_ids()));
create policy resolutions_update on public.resolutions for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));
create policy resolutions_delete on public.resolutions for delete to app_user
  using (building_id in (select app.my_board_building_ids()));

create policy inspections_select on public.inspections for select to app_user
  using (
    building_id in (select app.my_board_building_ids())
    or (published and review_status = 'confirmed'
        and building_id in (select app.my_building_ids())
        and (visibility = 'owners'
             or (visibility = 'unit' and unit_id in (select app.my_unit_ids()))))
  );
create policy inspections_insert on public.inspections for insert to app_user
  with check (building_id in (select app.my_board_building_ids()));
create policy inspections_update on public.inspections for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));
create policy inspections_delete on public.inspections for delete to app_user
  using (building_id in (select app.my_board_building_ids()));

-- Contracts register: the board only (the contract document itself follows V).
create policy contracts_board on public.contracts for all to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- Deadlines: the board sees all; members see confirmed items marked for
-- owners whose source document they may see (the subquery runs under the
-- documents policy, so an unpublished or board-only source hides them).
create policy obligations_select on public.obligations for select to app_user
  using (
    building_id in (select app.my_board_building_ids())
    or (visibility = 'owners' and review_status = 'confirmed'
        and building_id in (select app.my_building_ids())
        and (document_id is null
             or document_id in (select d.id from public.documents d where d.deleted_at is null)))
  );
create policy obligations_insert on public.obligations for insert to app_user
  with check (building_id in (select app.my_board_building_ids()));
create policy obligations_update on public.obligations for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));
create policy obligations_delete on public.obligations for delete to app_user
  using (building_id in (select app.my_board_building_ids()));

-- Batch items: written by the uploader (board); the cron finds due items
-- through app.batch_items_due and then acts as that uploader.
create policy batch_items_board on public.batch_items for all to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- Supersession labels the chunks of a superseded resolution (M3 reads the flag).
create policy chunks_update on public.chunks for update to app_user
  using (building_id in (select app.my_board_building_ids()))
  with check (building_id in (select app.my_board_building_ids()));

-- ─── Grants (least privilege; column grants keep a row in its building and
-- on its document) ──────────────────────────────────────────────────────────
grant select, insert, delete on
  public.extracted_fields, public.resolutions, public.contracts, public.inspections,
  public.obligations, public.batch_items
to app_user;
grant update (value_json, original_value_json, quote, page_no, char_start, char_end,
              verification, verify_detail, review_status, reviewed_by_id, reviewed_at,
              ai_call_id, ordinal, updated_at)
  on public.extracted_fields to app_user;
grant update (meeting_date, number, title, text, outcome, votes_for, votes_against,
              votes_abstain, total_votes, present_share, topic, superseded_by_id,
              supersession_checked, source_page, char_start, char_end, review_status,
              updated_at)
  on public.resolutions to app_user;
grant update (counterparty_name, counterparty_ico, subject, signed_on, price_minor, currency,
              price_period, vat_included, start_date, end_date, notice_period_amount,
              notice_period_unit, auto_renewal, next_notice_on, source_page, char_start,
              char_end, review_status, updated_at)
  on public.contracts to app_user;
grant update (equipment, performed_on, result, next_due_on, inspector_name, defects_count,
              source_page, char_start, char_end, review_status, updated_at)
  on public.inspections to app_user;
grant update (source, title, detail, due_on, status, visibility, review_status, page_no,
              completed_at, updated_at)
  on public.obligations to app_user;
grant update (batch_id, status, last_error, updated_at) on public.batch_items to app_user;
grant update (superseded, updated_at) on public.chunks to app_user;

-- ─── Jobs ──────────────────────────────────────────────────────────────────
-- Batch items the cron must act on (M4.8): queued ones to submit, submitted
-- ones to poll. Returns the uploader, as whom the cron then works.
create function app.batch_items_due(p_limit int)
returns table (id uuid, building_id uuid, document_id uuid, content_version int,
               ai_call_id uuid, actor_user_id uuid, batch_id text,
               status public.batch_item_status)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if app.current_actor_kind() is distinct from 'job' then
    raise exception 'job context required' using errcode = '42501';
  end if;
  return query
    select b.id, b.building_id, b.document_id, b.content_version, b.ai_call_id,
           b.actor_user_id, b.batch_id::text, b.status
      from public.batch_items b
      join public.documents d on d.id = b.document_id
     where b.status in ('queued', 'submitted')
       and d.deleted_at is null
       and b.content_version = d.content_version
     order by b.created_at
     limit p_limit;
end;
$$;

revoke all on function app.batch_items_due(int) from public;
grant execute on function app.batch_items_due(int) to app_user;
