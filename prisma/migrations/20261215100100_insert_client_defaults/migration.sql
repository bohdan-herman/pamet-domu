-- Prisma Client (query compiler, Prisma 7) fills every field with a
-- non-database default on create: @default(now()), static defaults such as
-- @default(0) or @default(""), and @updatedAt. Only dbgenerated() defaults
-- are left to Postgres. An insert through the client therefore names these
-- columns, and the column-level INSERT grants of M2–M6 left them out, so
-- every such insert failed with "permission denied" (found by the M6 smoke
-- run against wrangler dev; 20261209200100 fixed updated_at only).
--
-- Granting them is harmless: timestamps and counters carry the client's
-- default; author_name and author_units are overwritten by the
-- author_snapshot triggers; suspicious_content and citations_revoked only
-- start at their defaults and are set later by the pipeline. Ids stay
-- ungranted where they are dbgenerated (not sent).
grant insert (created_at, published_at, author_name) on public.announcements to app_user;
grant insert (created_at) on public.conversations to app_user;
grant insert (created_at, suspicious_content) on public.documents to app_user;
grant insert (created_at, day_calls) on public.mcp_connections to app_user;
grant insert (created_at, citations_revoked) on public.messages to app_user;
grant insert (created_at, author_name) on public.request_messages to app_user;
grant insert (created_at) on public.request_reads to app_user;
grant insert (created_at, last_activity_at, author_name, author_units) on public.requests to app_user;
