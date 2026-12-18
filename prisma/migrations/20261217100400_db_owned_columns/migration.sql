-- M8 security review M3 (defense in depth for ADR 0004) and L8.
--
-- M3: Prisma names every column with a client-side default on insert, so
-- 20261215100100 granted app_user INSERT on created_at, last_activity_at,
-- published_at, day_calls, citations_revoked and suspicious_content. Any
-- future DAL path that spread client input into `data` would then let a
-- member pin a request on top of the inbox (a future created_at or
-- last_activity_at), reset an MCP daily cap, or store a history turn marked
-- "not revoked". The grants stay (the client must be able to name the
-- columns), but a BEFORE INSERT trigger now owns their values whenever the
-- runtime role inserts. Definer functions (the demo clone) and the owner
-- (migrations, seeds, tests) keep the values they give.
--
-- The MCP call counter moves into app.count_mcp_call(), and app_user loses
-- its UPDATE grant on call_day and day_calls.
--
-- L8: batch_items.actor_user_id (as whom the cron finishes a batch) must be
-- the inserting board member.

create function app_private.server_owned_defaults()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user <> 'app_user' then
    return new;
  end if;
  -- Clock time, not the transaction's: a question and its "not found"
  -- answer are inserted in one transaction and are read back in created_at
  -- order.
  new.created_at := clock_timestamp();
  case tg_table_name
    when 'requests' then
      new.last_activity_at := new.created_at;
    when 'messages' then
      new.citations_revoked := false;
    when 'announcements' then
      new.published_at := new.created_at;
    when 'documents' then
      new.suspicious_content := false;
    when 'mcp_connections' then
      new.day_calls := 0;
      new.call_day := null;
    else
      null;
  end case;
  return new;
end;
$$;
revoke all on function app_private.server_owned_defaults() from public;

create trigger server_owned_defaults before insert on public.announcements
  for each row execute function app_private.server_owned_defaults();
create trigger server_owned_defaults before insert on public.conversations
  for each row execute function app_private.server_owned_defaults();
create trigger server_owned_defaults before insert on public.documents
  for each row execute function app_private.server_owned_defaults();
create trigger server_owned_defaults before insert on public.mcp_connections
  for each row execute function app_private.server_owned_defaults();
create trigger server_owned_defaults before insert on public.messages
  for each row execute function app_private.server_owned_defaults();
create trigger server_owned_defaults before insert on public.request_messages
  for each row execute function app_private.server_owned_defaults();
create trigger server_owned_defaults before insert on public.request_reads
  for each row execute function app_private.server_owned_defaults();
create trigger server_owned_defaults before insert on public.requests
  for each row execute function app_private.server_owned_defaults();

-- ─── MCP call counter ──────────────────────────────────────────────────────
-- Counts one call on the caller's live connection of this client in this
-- building, granted no later than the token was issued; returns the
-- connection and today's count, or no row.
create function app.count_mcp_call(p_building uuid, p_client text, p_issued_at bigint)
returns table (id uuid, day_calls int)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := app.current_user_id();
begin
  if v_uid is null or app.current_actor_kind() is distinct from 'user' then
    raise exception 'user context required' using errcode = '42501';
  end if;
  return query
    update public.mcp_connections c
       set last_used_at = now(),
           day_calls = case when c.call_day = current_date then c.day_calls + 1 else 1 end,
           call_day = current_date
     where c.user_id = v_uid and c.building_id = p_building
       and c.client_id = p_client and c.revoked_at is null
       and c.building_id in (select app.my_building_ids())
       and date_trunc('second', c.granted_at) <= to_timestamp(p_issued_at)
    returning c.id, c.day_calls;
end;
$$;
grant execute on function app.count_mcp_call(uuid, text, bigint) to app_user;

revoke update (call_day, day_calls) on public.mcp_connections from app_user;

-- ─── L8 ────────────────────────────────────────────────────────────────────
alter policy batch_items_board on public.batch_items
  with check (building_id in (select app.my_board_building_ids())
              and actor_user_id = (select app.current_user_id()));
