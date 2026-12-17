-- M8 final fix pass, security re-check N2: buildings nobody has vouched for
-- spend from one shared pool. Its own migration: a new enum value cannot be
-- used in the transaction that adds it.
ALTER TYPE "budget_scope" ADD VALUE 'open_month';
