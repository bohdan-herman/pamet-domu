-- M8 final fix pass, QA-16: "Ano, nahrazuje" links the old resolution to the
-- new one and marks the old one's chunks superseded (answers label and
-- down-weight them, ADR 0009). When the link goes away again — the new
-- resolution is deleted by re-derivation after the board rejects one of its
-- key fields, and the FK sets superseded_by_id to null — the old resolution
-- is in force again, so its chunks are un-marked here. A chunk stays marked
-- while another superseded resolution of the same document still covers it.
-- Referential actions run as UPDATEs on the referencing table, so the
-- trigger also fires for ON DELETE SET NULL.

create function app_private.resolution_back_in_force()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.source_page is null or new.char_start is null or new.char_end is null then
    return null;
  end if;
  update public.chunks c
     set superseded = false, updated_at = now()
   where c.document_id = new.document_id
     and c.superseded
     and c.page_from <= new.source_page and c.page_to >= new.source_page
     and (c.page_from < new.source_page or c.char_start < new.char_end)
     and (c.page_to > new.source_page or c.char_end > new.char_start)
     and not exists (
       select 1 from public.resolutions o
        where o.document_id = new.document_id and o.id <> new.id
          and o.superseded_by_id is not null
          and o.source_page is not null and o.char_start is not null and o.char_end is not null
          and c.page_from <= o.source_page and c.page_to >= o.source_page
          and (c.page_from < o.source_page or c.char_start < o.char_end)
          and (c.page_to > o.source_page or c.char_end > o.char_start));
  return null;
end;
$$;
revoke all on function app_private.resolution_back_in_force() from public;

create trigger resolutions_back_in_force
  after update of superseded_by_id on public.resolutions
  for each row
  when (old.superseded_by_id is not null and new.superseded_by_id is null)
  execute function app_private.resolution_back_in_force();
