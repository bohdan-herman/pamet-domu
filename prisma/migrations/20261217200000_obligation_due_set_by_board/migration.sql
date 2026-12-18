-- M8 QA fix pass (docs/qa/crud-and-filters.md), QA-07: a deadline the
-- board moved ("Odložit…") keeps its date when the document's registers are
-- derived again. The flag records that due_on is
-- the board's decision, not the extracted date; only the board's postpone
-- sets it (app_user may update the column, RLS keeps it to the board).
alter table public.obligations
  add column due_on_set_by_board boolean not null default false;
grant update (due_on_set_by_board) on public.obligations to app_user;
