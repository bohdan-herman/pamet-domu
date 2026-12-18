-- M8 QA fix pass (docs/qa/crud-and-filters.md), QA-08: supersession never
-- forms a cycle. The app refuses it first (only a
-- resolution in force may replace one, never itself); this trigger is the
-- defence in depth: following superseded_by_id from the new successor must
-- not lead back to the row being replaced. Security definer so the walk sees
-- the whole chain whatever the caller's RLS view; the chain stays inside one
-- building (both ends are the caller's rows, checked by the update policy).
create function app_private.refuse_supersession_cycle()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.superseded_by_id is null then
    return new;
  end if;
  if exists (
    with recursive chain(id, depth) as (
      select new.superseded_by_id, 1
      union all
      select r.superseded_by_id, c.depth + 1
        from chain c
        join public.resolutions r on r.id = c.id
       where r.superseded_by_id is not null and c.depth < 1000
    )
    select 1 from chain where id = new.id
  ) then
    raise exception 'supersession cycle' using errcode = 'check_violation',
      constraint = 'resolutions_supersession_acyclic';
  end if;
  return new;
end;
$$;
revoke all on function app_private.refuse_supersession_cycle() from public;

create trigger refuse_supersession_cycle
  before insert or update of superseded_by_id on public.resolutions
  for each row execute function app_private.refuse_supersession_cycle();
