-- M8 fix: demo copies get RFC 9562 version-4 ids.
--
-- app_private.demo_id cast a bare md5 to uuid, so the version and variant
-- nibbles were whatever the hash said. The app validates ids with zod's
-- z.uuid(), which requires a valid version and variant: in a demo copy a
-- reloaded answer dropped every stored citation and document links failed
-- their route-parameter check. The id is still derived from the copy's
-- random id and the template row's id (so references map without a lookup
-- table); only the version nibble (4) and the variant bits (10) are fixed,
-- which leaves 122 bits of the hash.
create or replace function app_private.demo_id(p_copy uuid, p_id uuid)
returns uuid
language sql immutable set search_path = ''
as $$
  select case when p_id is null then null else (
    select (substr(h, 1, 12) || '4' || substr(h, 14, 3)
            || substr('89ab', (get_byte(decode(substr(h, 17, 2), 'hex'), 0) & 3) + 1, 1)
            || substr(h, 18))::uuid
      from (select md5(p_copy::text || p_id::text) as h) as hash
  ) end
$$;
