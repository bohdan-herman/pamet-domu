-- M8 security review M1: demo copies spend from their own pool.
--
-- A new budget scope for every demo building together (the template and its
-- copies). Its own migration: a new enum value cannot be used in the
-- transaction that adds it, and the next migration's check constraint does.
ALTER TYPE "budget_scope" ADD VALUE 'demo_month';
