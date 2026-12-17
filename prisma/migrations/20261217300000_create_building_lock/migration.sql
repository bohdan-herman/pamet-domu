-- M8 final fix pass, QA-13 / security re-check N3: the five-a-day building
-- cap counted the user's recent buildings and inserted without a lock, so
-- concurrent calls at four buildings all passed. The count now runs under a
-- per-user transaction-scoped advisory lock.
create or replace function app.create_building(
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
  -- Each building has its own AI month; a script creating buildings would
  -- multiply it (security review M1). Five a day is plenty for a person.
  -- One creation per user at a time, so concurrent calls cannot all pass
  -- the count (QA-13, security re-check N3).
  perform pg_advisory_xact_lock(hashtext('app.create_building:' || v_uid::text));
  if (select count(*) from public.buildings b
       where b.created_by_id = v_uid and b.created_at > now() - interval '1 day') >= 5 then
    raise exception 'too many buildings today' using errcode = 'P0001', hint = 'building_limit';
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
