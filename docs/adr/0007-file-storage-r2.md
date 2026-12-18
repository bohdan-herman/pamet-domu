# 0007 — File storage: private R2 bucket, presigned PUT for uploads, Worker-streamed reads after an RLS check

- Status: accepted (2026-12-08)
- Date: 2026-12-08

## Context

Documents are PDFs up to 20 MB. Access must follow the same rules as the
`documents` row (ADR 0004). Supabase Storage is out (author's decision).

Facts checked on 2026-12-08 ([pricing](https://developers.cloudflare.com/r2/pricing/),
[presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/),
[CORS](https://developers.cloudflare.com/r2/buckets/cors/),
[limits](https://developers.cloudflare.com/r2/platform/limits/)):
Free tier 10 GB-month, 1 M class A, 10 M class B operations, free egress;
presigned URLs work only on the S3 endpoint (not custom domains), expire in
1 s–7 days, no presigned POST; the Worker binding cannot sign — use `aws4fetch`;
uploads through a Worker are capped by the request body limit (100 MB on Free
zones); expired presigned URLs return 403 without CORS headers.

## Considered options

1. **Presigned PUT straight to R2** + **reads streamed by the Worker** after a
   database check.
2. Uploads and reads both through the Worker.
3. Presigned GET URLs handed to the browser.
4. Neon/Postgres `bytea` (no).

## Decision

- Bucket `pamet-domu-docs` (and `-preview`), **private**, no public access, no
  custom domain. Optional EU jurisdiction (decision for the user at creation).
- Object key: `b/{buildingId}/d/{documentId}/v{contentVersion}.pdf` — no file
  names or personal data in keys. Demo copies reference the template
  building's objects read-only (`tpl/...`); they are never copied.
- **Upload**: `createUpload` inserts the row (RLS: board only) and returns a
  presigned PUT for that exact key, `Content-Type: application/pdf`, 10-minute
  expiry. CORS allows `PUT` from the app origins only. `confirmUpload` checks
  size, magic bytes (`%PDF-`) and the client-sent SHA-256 against a
  server-computed one in the consumer; a mismatch fails the document.
- **Read**: `GET /api/documents/:id/file` loads the row under RLS (none → 404),
  then streams `DOCS_BUCKET.get(key, { range })` with `Accept-Ranges` so pdf.js
  can fetch pages lazily; `Cache-Control: private, no-store`;
  `Content-Disposition: inline; filename="document.pdf"`;
  `X-Content-Type-Options: nosniff`.
- **Delete**: soft delete in the database; a purge job removes objects of
  documents deleted more than 7 days ago, and of expired demo copies.
- The R2 API token used for presigning is **bucket-scoped, Object Read &
  Write**, stored as Worker secrets; it is used only to sign PUT URLs.

## Consequences

- Good: large uploads never pass through the Worker; every read is
  authorised by the database; shareable links cannot leak documents.
- Good: S3 API → the same code works with S3 on AWS.
- Bad: reads cost Worker requests (pdf.js Range requests); fine at demo scale.
- Bad: a confirm step is needed because R2 has no upload webhook tied to our
  row (event notifications are possible later).

## As built (M2, written 2026-12-09, unverified until M8)

Keys `b/{building}/d/{document}/v{n}.pdf` (ids only, checked by a database
constraint). Presigned PUT with `aws4fetch`: 600 s, one key, the content
type signed; the CSP's `connect-src` names exactly the bucket's S3 origin.
Confirm reads the first KiB (`%PDF-`) and the size; the ingestion step
recomputes the SHA-256. Downloads go through the Worker
(`/api/b/:building/documents/:id/file`, RLS row check, one `Range`,
`private, no-store`, `nosniff`), never through presigned GETs. Without the
signing secrets uploads answer "unavailable" instead of failing the app;
locally a Worker route stores the file in Miniflare's R2. CORS files:
`infra/r2-cors.{preview,production}.json`. Duplicate files: one live copy
per building (partial unique index on `file_sha256`); an abandoned
`uploading` row of the same file is soft-deleted and replaced.

## Links

- https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- https://developers.cloudflare.com/r2/buckets/cors/
- https://github.com/mhart/aws4fetch
