-- The upload creates the R2 key b/{building}/d/{document}/v1.pdf before the
-- row exists (file_key is insert-only), so the application chooses the
-- document id: a random UUID from the Worker (crypto.randomUUID). The column
-- grant of the previous migration left `id` out.
grant insert (id) on public.documents to app_user;
