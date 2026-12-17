-- M8 fix pass: demo fair use (security review M2), demo dates relative to
-- the visitor's day (design review M-11) and named job contexts for the demo
-- and retention functions (security review L9).
--
-- M2: app.clone_demo_building recycled the oldest copies beyond the cap
-- whatever their age, so one script could destroy every visitor's fresh
-- copy. Now only copies older than 30 minutes are recycled; when the cap is
-- still reached the clone raises hint 'demo_full' and the landing says the
-- demo is full for now.
--
-- M-11: the template's dates are absolute, so a copy made months after the
-- seed opened with every deadline overdue. The clone now moves the
-- deadlines (obligations, the derived next-inspection and notice dates,
-- announcements' "valid until") by the days between the template's story
-- date (p_story_date, src/lib/demo.ts) and the visitor's day, and activity
-- timestamps (announcements, requests, messages, reads) by the time since
-- the template was seeded. Facts quoted from documents (meeting dates,
-- signatures, inspection dates, contract terms) are never moved.
--
-- L9: app_private.require_job(name) checks the signed context's job name,
-- so a bug in one job path (e.g. the demo start's purge) cannot call the
-- others.

create function app_private.require_job(p_job text)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if app.current_actor_kind() is distinct from 'job'
     or app.current_context()->>'job' is distinct from p_job then
    raise exception 'job context % required', p_job using errcode = '42501';
  end if;
end;
$$;
revoke all on function app_private.require_job(text) from public;

drop function app.clone_demo_building(uuid, uuid[], uuid[], jsonb, interval, int);

create function app.clone_demo_building(
  p_template uuid, p_from uuid[], p_to uuid[], p_personas jsonb,
  p_ttl interval, p_max_active int, p_story_date date)
returns table (building_id uuid, recycled int)
language plpgsql security definer set search_path = ''
as $$
declare
  v_new      uuid := gen_random_uuid();
  v_recycled int;
  v_active   int;
  -- Deadlines move by the days since the template's story date; activity
  -- (announcements, requests) by the time since the template was seeded.
  v_days     int := coalesce((now() at time zone 'Europe/Prague')::date - p_story_date, 0);
  v_since    interval;
begin
  perform app_private.require_job('demo.clone');
  if p_ttl is null or p_ttl <= interval '0' or p_ttl > interval '7 days'
     or p_max_active is null or p_max_active < 1 then
    raise exception 'invalid demo limits' using errcode = '22023';
  end if;
  if not exists (select 1 from public.buildings b where b.id = p_template and b.is_demo_template) then
    raise exception 'not the demo template' using errcode = 'P0001', hint = 'demo_template';
  end if;
  -- Every active template member maps to exactly one new user, the new
  -- users belong to nothing yet, and the personas name only new users.
  if cardinality(p_from) is distinct from cardinality(p_to)
     or cardinality(p_from) <> (select count(distinct f) from unnest(p_from) f)
     or cardinality(p_to) <> (select count(distinct t) from unnest(p_to) t)
     or exists (select 1 from public.memberships m
                 where m.building_id = p_template and m.status = 'active'
                   and m.user_id <> all (p_from))
     or exists (select 1 from unnest(p_from) f
                 where not exists (select 1 from public.memberships m
                                    where m.building_id = p_template and m.status = 'active'
                                      and m.user_id = f))
     or exists (select 1 from public.memberships m where m.user_id = any (p_to))
     or jsonb_typeof(p_personas) is distinct from 'array'
     or exists (select 1 from jsonb_array_elements(p_personas) p
                 where (p->>'userId')::uuid is null or (p->>'userId')::uuid <> all (p_to)) then
    raise exception 'persona map does not match the template' using errcode = 'P0001',
      hint = 'demo_personas';
  end if;

  perform pg_advisory_xact_lock(hashtext('app.clone_demo_building'));
  -- Recycle only copies at least 30 minutes old (security review M2): a
  -- visitor's fresh copy is never taken by someone else's start. When the
  -- cap is still reached, the demo is full for now.
  with doomed as (
    select d.id from public.demo_copies d
     where d.expires_at > now() and d.created_at < now() - interval '30 minutes'
     order by d.created_at asc
     limit greatest((select count(*) from public.demo_copies a where a.expires_at > now())
                    - (p_max_active - 1), 0))
  -- expires_at keeps milliseconds: truncate, so it never rounds past now().
  update public.demo_copies d set expires_at = date_trunc('milliseconds', now())
    from doomed where d.id = doomed.id;
  get diagnostics v_recycled = row_count;
  select count(*) into v_active from public.demo_copies d where d.expires_at > now();
  if v_active >= p_max_active then
    raise exception 'demo is full' using errcode = 'P0001', hint = 'demo_full';
  end if;
  -- The template's latest activity lands at the clone's moment.
  select now() - greatest(
           t.created_at,
           coalesce((select max(rm.created_at) from public.request_messages rm
                      where rm.building_id = p_template), t.created_at),
           coalesce((select max(a.created_at) from public.announcements a
                      where a.building_id = p_template), t.created_at))
    into v_since
    from public.buildings t where t.id = p_template;

  insert into public.buildings (id, name, street, city, postal_code, created_by_id, is_demo_template)
  select v_new, t.name, t.street, t.city, t.postal_code,
         p_to[array_position(p_from, t.created_by_id)], false
    from public.buildings t where t.id = p_template;

  insert into public.units (id, building_id, label, floor, share_numerator, share_denominator,
                            created_at, updated_at)
  select app_private.demo_id(v_new, u.id), v_new, u.label, u.floor, u.share_numerator,
         u.share_denominator, u.created_at, u.updated_at
    from public.units u where u.building_id = p_template;

  insert into public.memberships (id, building_id, user_id, role, status, created_at, updated_at)
  select app_private.demo_id(v_new, m.id), v_new, p_to[array_position(p_from, m.user_id)],
         m.role, 'active', now(), now()
    from public.memberships m where m.building_id = p_template and m.status = 'active';

  insert into public.unit_owners (id, building_id, membership_id, unit_id, created_at)
  select app_private.demo_id(v_new, uo.id), v_new, app_private.demo_id(v_new, uo.membership_id),
         app_private.demo_id(v_new, uo.unit_id), uo.created_at
    from public.unit_owners uo
    join public.memberships m on m.id = uo.membership_id and m.status = 'active'
   where uo.building_id = p_template;

  insert into public.documents (id, building_id, unit_id, title, doc_type, visibility, published,
         status, file_key, file_sha256, mime_type, size_bytes, page_count, language,
         document_date, text_source, content_version, is_synthetic, source_note,
         suspicious_content, processing_error, uploaded_by_id, created_at, updated_at)
  select app_private.demo_id(v_new, d.id), v_new, app_private.demo_id(v_new, d.unit_id), d.title,
         d.doc_type, d.visibility, d.published, d.status, d.file_key, d.file_sha256, d.mime_type,
         d.size_bytes, d.page_count, d.language, d.document_date, d.text_source,
         d.content_version, d.is_synthetic, d.source_note, d.suspicious_content,
         d.processing_error, p_to[array_position(p_from, d.uploaded_by_id)], d.created_at,
         d.updated_at
    from public.documents d where d.building_id = p_template and d.deleted_at is null;

  -- Visibility, unit and publication are overwritten from the new document
  -- by the copy_visibility triggers; the values given here are the same.
  insert into public.document_pages (id, document_id, building_id, visibility, unit_id, published,
         page_no, text, text_source, char_count, created_at, updated_at)
  select app_private.demo_id(v_new, p.id), app_private.demo_id(v_new, p.document_id), v_new,
         p.visibility, app_private.demo_id(v_new, p.unit_id), p.published, p.page_no, p.text,
         p.text_source, p.char_count, p.created_at, p.updated_at
    from public.document_pages p
    join public.documents d on d.id = p.document_id and d.deleted_at is null
   where p.building_id = p_template;

  insert into public.chunks (id, document_id, building_id, visibility, unit_id, published,
         superseded, ordinal, page_from, page_to, char_start, char_end, heading, text,
         token_count, content_hash, embedding, created_at, updated_at)
  select app_private.demo_id(v_new, c.id), app_private.demo_id(v_new, c.document_id), v_new,
         c.visibility, app_private.demo_id(v_new, c.unit_id), c.published, c.superseded,
         c.ordinal, c.page_from, c.page_to, c.char_start, c.char_end, c.heading, c.text,
         c.token_count, c.content_hash, c.embedding, c.created_at, c.updated_at
    from public.chunks c
    join public.documents d on d.id = c.document_id and d.deleted_at is null
   where c.building_id = p_template;

  -- Finished steps only: a pending one would make the reclaim job process
  -- the template's file again inside the copy.
  insert into public.ingest_steps (id, document_id, building_id, content_version, step, status,
         attempts, run_id, started_at, finished_at, last_error, created_at, updated_at)
  select app_private.demo_id(v_new, s.id), app_private.demo_id(v_new, s.document_id), v_new,
         s.content_version, s.step, s.status, s.attempts, s.run_id, s.started_at, s.finished_at,
         s.last_error, s.created_at, s.updated_at
    from public.ingest_steps s
    join public.documents d on d.id = s.document_id and d.deleted_at is null
   where s.building_id = p_template and s.status in ('done', 'failed', 'skipped');

  insert into public.extracted_fields (id, document_id, building_id, entity_type, entity_key,
         ordinal, field_key, value_json, original_value_json, quote, page_no, char_start,
         char_end, verification, verify_detail, review_status, reviewed_by_id, reviewed_at,
         ai_call_id, created_at, updated_at)
  select app_private.demo_id(v_new, f.id), app_private.demo_id(v_new, f.document_id), v_new,
         f.entity_type, f.entity_key, f.ordinal, f.field_key, f.value_json,
         f.original_value_json, f.quote, f.page_no, f.char_start, f.char_end, f.verification,
         f.verify_detail, f.review_status, p_to[array_position(p_from, f.reviewed_by_id)],
         f.reviewed_at, null, f.created_at, f.updated_at
    from public.extracted_fields f
    join public.documents d on d.id = f.document_id and d.deleted_at is null
   where f.building_id = p_template;

  insert into public.resolutions (id, building_id, document_id, visibility, unit_id, published,
         entity_key, meeting_date, number, title, text, outcome, votes_for, votes_against,
         votes_abstain, total_votes, present_share, topic, superseded_by_id,
         supersession_checked, source_page, char_start, char_end, review_status, created_at,
         updated_at)
  select app_private.demo_id(v_new, r.id), v_new, app_private.demo_id(v_new, r.document_id),
         r.visibility, app_private.demo_id(v_new, r.unit_id), r.published, r.entity_key,
         r.meeting_date, r.number, r.title, r.text, r.outcome, r.votes_for, r.votes_against,
         r.votes_abstain, r.total_votes, r.present_share, r.topic,
         (select app_private.demo_id(v_new, s.id)
            from public.resolutions s
            join public.documents sd on sd.id = s.document_id and sd.deleted_at is null
           where s.id = r.superseded_by_id),
         r.supersession_checked, r.source_page, r.char_start, r.char_end, r.review_status,
         r.created_at, r.updated_at
    from public.resolutions r
    join public.documents d on d.id = r.document_id and d.deleted_at is null
   where r.building_id = p_template;

  insert into public.contracts (id, building_id, document_id, entity_key, counterparty_name,
         counterparty_ico, subject, signed_on, price_minor, currency, price_period, vat_included,
         start_date, end_date, notice_period_amount, notice_period_unit, auto_renewal,
         next_notice_on, source_page, char_start, char_end, review_status, created_at,
         updated_at)
  select app_private.demo_id(v_new, k.id), v_new, app_private.demo_id(v_new, k.document_id),
         k.entity_key, k.counterparty_name, k.counterparty_ico, k.subject, k.signed_on,
         k.price_minor, k.currency, k.price_period, k.vat_included, k.start_date, k.end_date,
         k.notice_period_amount, k.notice_period_unit, k.auto_renewal, k.next_notice_on + v_days,
         k.source_page, k.char_start, k.char_end, k.review_status, k.created_at, k.updated_at
    from public.contracts k
    join public.documents d on d.id = k.document_id and d.deleted_at is null
   where k.building_id = p_template;

  insert into public.inspections (id, building_id, document_id, visibility, unit_id, published,
         entity_key, equipment, performed_on, result, next_due_on, inspector_name,
         defects_count, source_page, char_start, char_end, review_status, created_at, updated_at)
  select app_private.demo_id(v_new, i.id), v_new, app_private.demo_id(v_new, i.document_id),
         i.visibility, app_private.demo_id(v_new, i.unit_id), i.published, i.entity_key,
         i.equipment, i.performed_on, i.result, i.next_due_on + v_days, i.inspector_name,
         i.defects_count,
         i.source_page, i.char_start, i.char_end, i.review_status, i.created_at, i.updated_at
    from public.inspections i
    join public.documents d on d.id = i.document_id and d.deleted_at is null
   where i.building_id = p_template;

  insert into public.obligations (id, building_id, document_id, entity_key, source, title,
         detail, due_on, status, visibility, review_status, page_no, completed_at,
         created_by_id, assignee_id, created_at, updated_at)
  select app_private.demo_id(v_new, o.id), v_new, app_private.demo_id(v_new, o.document_id),
         o.entity_key, o.source, o.title, o.detail, o.due_on + v_days, o.status, o.visibility,
         o.review_status, o.page_no, o.completed_at + make_interval(days => v_days),
         p_to[array_position(p_from, o.created_by_id)],
         p_to[array_position(p_from, o.assignee_id)], o.created_at, o.updated_at
    from public.obligations o
    left join public.documents d on d.id = o.document_id
   where o.building_id = p_template and (o.document_id is null or d.deleted_at is null);

  -- Author names are snapshot again by the triggers, from the personas' profiles.
  insert into public.announcements (id, building_id, author_id, title, body, valid_until, status,
         published_at, created_at, updated_at)
  select app_private.demo_id(v_new, a.id), v_new, p_to[array_position(p_from, a.author_id)],
         a.title, a.body, a.valid_until + v_days, a.status, a.published_at + v_since,
         a.created_at + v_since, a.updated_at + v_since
    from public.announcements a where a.building_id = p_template;

  -- Requests lose their link to the author's chat (conversations are not copied).
  insert into public.requests (id, building_id, author_id, subject, category, status,
         from_message_id, origin_question, answer_link, idempotency_key, last_activity_at,
         closed_at, created_at, updated_at)
  select app_private.demo_id(v_new, q.id), v_new, p_to[array_position(p_from, q.author_id)],
         q.subject, q.category, q.status, null, q.origin_question, false, q.idempotency_key,
         q.last_activity_at + v_since, q.closed_at + v_since, q.created_at + v_since,
         q.updated_at + v_since
    from public.requests q where q.building_id = p_template;

  insert into public.request_messages (id, request_id, building_id, author_id, body,
         is_board_reply, ai_drafted, ai_edited, citations, created_at, updated_at)
  select app_private.demo_id(v_new, rm.id), app_private.demo_id(v_new, rm.request_id), v_new,
         p_to[array_position(p_from, rm.author_id)], rm.body, rm.is_board_reply, rm.ai_drafted,
         rm.ai_edited, app_private.demo_citations(v_new, rm.citations), rm.created_at + v_since,
         rm.updated_at + v_since
    from public.request_messages rm where rm.building_id = p_template;

  -- The message trigger reopened owners' threads and marked senders' reads:
  -- put the template's state back.
  update public.requests c
     set status = q.status, closed_at = q.closed_at + v_since,
         last_activity_at = q.last_activity_at + v_since
    from public.requests q
   where q.building_id = p_template and c.id = app_private.demo_id(v_new, q.id);

  insert into public.request_reads (id, building_id, request_id, user_id, read_at,
         created_at, updated_at)
  select app_private.demo_id(v_new, r.id), v_new, app_private.demo_id(v_new, r.request_id),
         p_to[array_position(p_from, r.user_id)], r.read_at + v_since, r.created_at + v_since,
         r.updated_at + v_since
    from public.request_reads r
   where r.building_id = p_template and r.user_id = any (p_from)
  on conflict (request_id, user_id) do update set read_at = excluded.read_at;

  insert into public.demo_copies (building_id, personas, expires_at)
  values (v_new, p_personas, now() + p_ttl);

  perform app_private.write_audit(v_new, 'demo.create', 'building', v_new,
                                  jsonb_build_object('recycled', v_recycled));
  return query select v_new, v_recycled;
end;
$$;

create or replace function app.demo_template()
returns table (template_id uuid, user_id uuid, role public.member_role, unit_labels text[])
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app_private.require_job('demo.template');
  return query
    select b.id, m.user_id, m.role,
           array(select u.label::text
                   from public.unit_owners uo
                   join public.units u on u.id = uo.unit_id
                  where uo.membership_id = m.id
                  order by u.label)
      from public.buildings b
      join public.memberships m on m.building_id = b.id and m.status = 'active'
     where b.is_demo_template
     order by m.role, m.user_id;
end;
$$;


create or replace function app.expired_demo_copies(p_limit int)
returns table (building_id uuid, user_ids uuid[])
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app_private.require_job('demo.purge');
  return query
    select d.building_id,
           array(select (p->>'userId')::uuid from jsonb_array_elements(d.personas) p)
      from public.demo_copies d
     where d.expires_at <= now()
     order by d.expires_at
     limit least(greatest(p_limit, 1), 100);
end;
$$;


create or replace function app.delete_demo_copy(p_building uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  perform app_private.require_job('demo.purge');
  delete from public.buildings b
   where b.id = p_building
     and not b.is_demo_template
     and exists (select 1 from public.demo_copies d
                  where d.building_id = b.id and d.expires_at <= now());
  return found;
end;
$$;


create or replace function app.purge_retention(p_ledger interval)
returns table (ai_calls int, budget_counters int)
language plpgsql security definer set search_path = ''
as $$
declare
  v_calls    int;
  v_counters int;
begin
  perform app_private.require_job('retention');
  if p_ledger is null or p_ledger < interval '90 days' then
    raise exception 'retention below 90 days' using errcode = '22023';
  end if;
  delete from public.ai_calls c
   where c.status <> 'reserved' and c.created_at < now() - p_ledger;
  get diagnostics v_calls = row_count;
  delete from public.budget_counters b
   where b.period_start < (now() - p_ledger)::date;
  get diagnostics v_counters = row_count;
  return query select v_calls, v_counters;
end;
$$;


-- Every caller now names its job.
drop function app_private.require_job();

grant execute on function
  app.clone_demo_building(uuid, uuid[], uuid[], jsonb, interval, int, date)
to app_user;
