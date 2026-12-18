-- M8 security review L9: the job functions checked only that the context
-- was *a* job, so any job could run any of them. Each now requires the job
-- that owns it (the name withJob() signs into app.ctx); the demo functions
-- were moved to named jobs in 20261217100200. Bodies are unchanged.

create or replace function app.stale_ingest_steps(
  p_pending_for interval, p_running_for interval, p_max_attempts int, p_limit int)
returns table (document_id uuid, building_id uuid, content_version int,
               step public.ingest_step_kind, actor_user_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app_private.require_job('reclaim_ingest');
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

create or replace function app.release_stale_ai_reservations(p_older_than interval)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  n int := 0;
begin
  perform app_private.require_job('release_reservations');
  for r in select id from public.ai_calls
            where status = 'reserved' and created_at < now() - p_older_than
            for update skip locked loop
    perform app.settle_ai_call(r.id, 0, 0, 0, 0, 0, null, 'stale', null, true);
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function app.batch_items_due(p_limit int)
returns table (id uuid, building_id uuid, document_id uuid, content_version int,
               ai_call_id uuid, actor_user_id uuid, batch_id text,
               status public.batch_item_status)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app_private.require_job('poll_batches');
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
