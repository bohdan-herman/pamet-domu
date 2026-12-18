-- The drive pages with a keyset cursor on (created_at, id) that travels as
-- a JavaScript Date, which holds milliseconds. With microsecond timestamps a
-- row in the same millisecond as the last one shown could be skipped, so
-- documents keep milliseconds only (the cursor is then exact).
alter table public.documents alter column created_at type timestamptz(3);
