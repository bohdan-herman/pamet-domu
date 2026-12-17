# QA matrix: CRUD and filters (M8)

Independent QA pass over `feat/build` at `72fcbda` (2026-12-17). Scope: every
entity × create / read / update / delete (or archive / revoke) × actor, and
every list's filters, search, sorting, pagination and counts, for the board
and owners. Report only: no product code was changed.

**How to run:** `pnpm test:qa` (Vitest project `qa`, `tests/qa/**`). Its
global setup creates and migrates its own database `pamet_domu_qa` on the
Docker Postgres (`:55432`), gives the runtime roles their local passwords and
stores a fresh context key — it never touches `pamet_domu_test` or the dev
database (override with `QA_DATABASE_URL_OWNER`; the two shared names are
refused). Every test file builds its own buildings (`tests/qa/support/fixtures.ts`),
so counts and pages see only the rows the file inserted. Reads and writes go
through the real data layer (`src/server/dal/**`) as `app_user` with a signed
context, exactly as the Worker runs them; rows are seeded as the owner.

**Result at `72fcbda`:** 123 tests, **109 pass** (verified behaviour) and
**14 fail** — every failing test pins one of the 9 defects below and fails on
the defective behaviour itself (assertion on the result, not on setup).

## Legend

| Mark | Meaning |
|---|---|
| OK | expected = observed, pinned by a passing test in `tests/qa/` |
| **QA-nn** | defect, pinned by a failing test named after it |
| GAP | specified in the brief / screens but not built (no test: nothing to call) |
| n/a | operation not offered by the product (by design or not specified) |
| ext | covered by the existing suites (file named), not repeated here |

Actors: **O** owner of the building (unit 12), **B** board member, **X**
another building (its board member, or a forged viewer carrying this
building's id — what a guard bug would hand the DAL; RLS alone must stop it),
**A** anonymous (no signed context), **M** an MCP token (the member's
assistant; same DAL, `mcpConnectionId` set).

Anonymous: every DAL entry point needs a viewer, and route guards answer
`unauthenticated` / not-found before any query. At the database layer an
anonymous transaction reads and writes nothing on every table: **ext**
`tests/db/policy-matrix.test.ts` (T1, every table × operation × actor), and
re-checked here for `buildings` (select and `app.create_building`).

## Defects

| ID | Severity | Entity / list | Defect | Test (`tests/qa/…`) |
|---|---|---|---|---|
| QA-01 | Medium | Drive search | Search is diacritic-sensitive: `vytah` does not find "Revize výtahu" / "VÝTAHU", `simek` not "Šimek", `revíze` not "Revize". Czech users often type without háčky/čárky; the app's own FTS folds them (`cs_simple` = simple + unaccent) but the drive uses Prisma `contains` (ILIKE). Confirmed in the UI on :8792 (demo, owner): `výtah` → 1 document, `vytah` → 0. Case folding works (`ŠIMEK` = `šimek`). | `documents.test.ts` › "QA-01 drive search is diacritic-sensitive" (3 tests) |
| QA-02 | Medium | Drive search | Only titles are searched. 04-screens § 6 specifies "Hledat podle názvu nebo textu…" and the no-results example "Pro „revize 2019“…"; the build narrowed it to titles (placeholder now "Hledat podle názvu…") without a recorded design decision. A word only in the text (`kotel`) finds nothing. | `documents.test.ts` › "QA-02 drive search ignores the document text" |
| QA-03 | Low | Drive search | `%` and `_` are LIKE wildcards (Prisma `contains` does not escape them): `%` lists every document, `_` matches any character, "100%" matches "100 anything". No leak (RLS still filters). UI: `?q=%` → "13 dokumentů" (all). | `documents.test.ts` › "QA-03 drive search treats % and _ as LIKE wildcards" (2 tests) |
| QA-04 | Low | Inbox "Načíst dalších" | A tampered / undecodable cursor is read as "no cursor": `listRequests` returns page 1 again and the client appends it a second time (duplicates). The drive's load-more and MCP `list_documents` refuse an invalid cursor. | `inbox.test.ts` › "QA-04 a tampered inbox cursor returns the first page again" |
| QA-05 | Low | Building home "Do 30 dní" | `loadHomeSummary` reads at most 15 deadlines, shows 8, and reports `moreDeadlines = n − 8`, so "a dalších N" never exceeds 7. 04-screens § 3 edge: 200 open deadlines → "a dalších 186". With 20 due: shows "a dalších 7" instead of 12. | `deadlines.test.ts` › "QA-05 the home's 'a dalších N' undercounts beyond 15 deadlines" |
| QA-06 | Low | Deadlines bulk status | `setObligationStatus` updates what RLS allows, then writes one `obligation.status` audit entry per *requested* id — also for an id of another building that was not touched. The foreign row itself is safe (RLS holds, verified); the audit trail is wrong, and the toast counts requested ids. | `deadlines.test.ts` › "QA-06 the audit trail records status changes that did not happen" |
| QA-07 | **Medium** | Deadlines ← review | Re-deriving a document's registers (`syncDocumentRegisters`, run by every review action) rewrites `due_on` of an existing obligation. A deadline the board postponed ("Odložit…") silently moves back to the extracted date as soon as any other field of the same document is confirmed, edited or reset. Status, `completed_at` and the assignee survive (verified). | `deadlines.test.ts` › "QA-07 re-deriving a document's registers undoes a postponed deadline" |
| QA-08 | Medium | Resolutions supersession | `decideSupersession` requires the replaced resolution to be older only when the new one has a meeting date. Two undated resolutions of one topic can replace each other: a cycle, and **both vanish** from the log (and from answers' "in force" set). The self case reaches the database check `resolutions_not_self_chk` and surfaces as an unhandled error (500) instead of the typed `not_found`. | `registers.test.ts` › "QA-08 undated resolutions can supersede each other" (3 tests) |
| QA-09 | Low | Members list | `listMembers` orders by `(status, created_at)` with no tie-break. Memberships created in one transaction (every demo copy's clone, seeds) share `created_at`, so their order is heap order; every other list breaks ties by `id`. | `identity.test.ts` › "QA-09 the member list has no tie-break for members who joined together" |

Spec gaps (not built, no test possible against the DAL):

| ID | Where | Gap |
|---|---|---|
| GAP-1 | Resolutions log (04-screens § 9.1, US-08) | No search: the header specifies "search", keyboard `/`; `ResolutionSearch` has topic, year and "Zobrazit nahrazená" only. |
| GAP-2 | Contracts, inspections (US-08 AC "sortable and filterable") | Contracts have one fixed order (nearest notice date) and no filter; inspections no filter or sort option. |
| GAP-3 | Ask conversation list (04-screens § 4) | The 30 most recent conversations only (`listConversations(limit = 30)`), no way to reach older ones; order by `last_message_at` without a tie-break. |

## Matrix: entities × operations × actors

Expected results follow the brief (US-xx), architecture § 6.1 and CLAUDE.md
("forbidden ⇒ not_found"). "denied" means the DAL refuses (typed
`not_found` / `false` / `null`) or the statement fails under RLS; in the app
the guard (`requireBoard` / `requireMember`) refuses first.

### Buildings

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create | OK any signed-in user, becomes board | OK | — | OK denied (`app.create_building` without context fails) | n/a | `identity.test.ts` › buildings |
| Read (my buildings, summary) | OK active memberships only; revoked member loses it | OK | OK summary `null` for forged id | OK nothing | ext `tests/db/mcp.test.ts` | `identity.test.ts` › buildings, members › revoke |
| Update / delete | n/a (not offered) | n/a | — | — | — | `identity.test.ts` › "observed: renaming or deleting…" |

### Members (memberships, unit_owners)

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create | via invite redemption (below) | via invite | — | — | n/a | `identity.test.ts` › invites |
| Read list | OK denied: never another member's e-mail | OK all, active first; **QA-09** tie order | OK empty | ext policy matrix | n/a | `identity.test.ts` › members |
| Update role | OK denied (`not_found`) | OK promote / demote; last board member refused (`last_board_member`) | OK denied | ext | n/a | `identity.test.ts` › members › role |
| Revoke | OK denied | OK; unit links removed; second revoke `not_found`; member drops out of `listMyBuildings` and units' owners | OK denied | ext | n/a | `identity.test.ts` › members › revoke |

### Invites

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create | OK denied (RLS) | OK, code returned once, hash stored | OK denied (RLS; forged unit → `not_found`) | n/a | n/a | `identity.test.ts` › invites |
| Read list | OK empty | OK 50 newest, usable first; states valid / used / expired / revoked computed | ext | — | n/a | `identity.test.ts` › invites › states and order |
| Preview by code | — | — | — | OK by code only (job context); unknown code `null` | n/a | `identity.test.ts` › invites › preview |
| Redeem | OK once; exhausted code `ok:false` (uniform) | | | | n/a | `identity.test.ts`; ext `tests/integration/members.test.ts` |
| Revoke | OK denied (`false`) | OK; second revoke `false` | OK denied | — | n/a | `identity.test.ts` › invites |

### Units

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create (bulk) | OK denied (RLS) | OK all-or-nothing; taken label → `existing` | OK denied | — | n/a | `identity.test.ts` › units |
| Read | OK labels, no owner names | OK natural order (`1A, 2, 7, 10, 12`), owners' names | OK empty | ext | n/a | `identity.test.ts` › units |
| Update / delete | n/a (not offered) | n/a | — | — | — | — |

### Documents (documents, pages, chunks)

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create (upload) | OK denied (RLS) | OK; duplicate SHA-256 → `duplicate` | OK denied (RLS) | — | n/a (no tool) | `documents.test.ts` › create, update |
| Read list / detail / file | OK published owners' docs + own unit's letters; board-only, unpublished, other unit → not found | OK every live document | OK nothing | ext | OK `list_documents` = the app's drive (owner and board) | `documents.test.ts` › read; `mcp-actor.test.ts` |
| Update visibility | OK denied (`not_found`) | OK | OK denied | — | n/a | `documents.test.ts` |
| Publish / withdraw | OK denied | OK; unprocessed → `not_ready` | OK denied | — | n/a | `documents.test.ts` |
| Retry failed | — | ext `tests/integration/documents.test.ts` | | | | |
| Delete | n/a (not offered; only abandoned uploads are soft-deleted on re-upload) | n/a | — | — | — | — |

### Conversations, messages (Ask)

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create (start turn) | OK; nothing above the floor → `not_found` turn, no model call | OK (own) | OK another member cannot continue someone's conversation (`not_found`) | — | n/a (MCP `search` has no conversation) | `announcements-conversations.test.ts` |
| Read | OK own only | OK own only — never an owner's conversation | OK `null` | ext | n/a | `announcements-conversations.test.ts`; ext `tests/db/conversations.test.ts` |
| Update / delete | n/a (not offered) | n/a | — | — | — | "observed: there is no rename or delete…" |

### Requests, request_messages, request_reads (Inbox)

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create | OK; author name and units are server snapshots | OK | OK denied (RLS) | — | OK `create_request` only with the write scope; author = member, audit `actor_kind = mcp` | `inbox.test.ts`; `mcp-actor.test.ts` |
| Read list / thread | OK own only; another owner's → `null` | OK all | OK `null` | ext | n/a (no tool) | `inbox.test.ts` |
| Reply | OK own thread; reopens answered / closed | OK; may set status | OK denied (`not_found`); another owner denied | — | n/a | `inbox.test.ts` |
| Update status / category | OK denied | OK (`closed_at` kept consistent) | OK denied | — | n/a | `inbox.test.ts` |
| Mark read | OK own; another owner's → `ok:false` | OK per member | ext | — | n/a | `inbox.test.ts` |
| Delete | n/a | n/a | — | — | — | — |

### Announcements and drafts

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Publish | OK denied (RLS) | OK | OK denied | — | n/a (tool cannot publish) | `announcements-conversations.test.ts` |
| Read published | OK | OK | OK empty | ext | n/a | same |
| Create draft | OK denied | OK | — | — | OK board token with write scope only; absent from owners' tokens | same; `mcp-actor.test.ts` |
| Read drafts | OK none | OK | — | — | — | same |
| Publish a draft | — | OK; author id **and name** follow the publisher (trigger on `author_id` update) | — | — | — | "a draft published by another board member…" |
| Discard draft | OK denied (`false`) | OK; twice → `false`; publishing a discarded draft → `null` | OK denied | — | — | same |
| Edit / delete published | n/a (not offered) | n/a | — | — | — | — |

### Extracted fields and review

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Read queue / document review | OK empty | OK | OK empty / `null` | ext | n/a | `registers.test.ts` › review queue |
| Confirm / edit / reject / reset | OK denied (`not_found`) | OK; last pending rejected → document leaves the queue | OK denied | — | n/a | same; ext `tests/integration/extraction.test.ts` |
| Bulk confirm verified / undo | — | OK (QA-07 fixture) | — | — | — | `deadlines.test.ts` › QA-07 |
| Mark reviewed | — | OK refused while fields are pending | — | — | — | `registers.test.ts` |
| Supersession | — | **QA-08** | — | — | — | `registers.test.ts` |

### Resolutions, contracts, inspections (registers)

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create / update / delete | derived from reviewed fields only (no direct CRUD) | same | — | — | — | ext `tests/integration/extraction.test.ts` |
| Read resolutions | OK confirmed rows of documents she may see | OK all incl. pending, board-only, unpublished | OK empty | ext | OK `list_resolutions` = app | `registers.test.ts`; `mcp-actor.test.ts` |
| Read contracts | OK empty (board only) | OK | OK empty | ext | n/a | `registers.test.ts` |
| Read inspections | OK confirmed, published only | OK incl. pending | ext | ext | n/a | `registers.test.ts` |

### Obligations / deadlines

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create (manual) | OK denied (RLS) | OK, confirmed at once | OK denied | — | n/a | `deadlines.test.ts` |
| Read | OK owners-visible, confirmed only; never an assignee name | OK all, assignee names | OK empty | ext | OK `list_deadlines` = app (owner and board) | `deadlines.test.ts`; `mcp-actor.test.ts` |
| Done / reopen / dismiss | OK denied | OK (`completed_at` set / cleared); **QA-06** audit | OK denied (foreign row untouched) | — | n/a | `deadlines.test.ts` |
| Assign | — | OK active board member or nobody; owner / stranger → `not_found` | OK denied | — | n/a | `deadlines.test.ts` |
| Postpone | — | OK reopens with the new date; **QA-07** reverted by re-derivation | OK denied | — | n/a | `deadlines.test.ts` |
| Delete | n/a (dismiss instead) | n/a | — | — | — | — |

### MCP connections

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create (consent) | OK for her building; another building → denied (RLS) | OK | OK denied | — | — | `identity.test.ts` › mcp_connections |
| Read | OK own active only; hidden once she leaves the building | OK own only | — | — | — | same |
| Revoke / renew | OK own; another member's → `null`; twice → `null`; re-grant renews the same row | | | | per-call live check: ext `tests/integration/mcp-oauth.test.ts` | same |

### Demo copies

| Op | O | B | X | A | M | Evidence |
|---|---|---|---|---|---|---|
| Create (clone) | job context only | — | — | the landing's button (job) | — | ext `tests/integration/demo.test.ts` |
| Read row | OK members of the copy | OK | OK nothing | — | — | `identity.test.ts` › demo copies |
| Delete (purge) | job only: expired copies deleted; a live copy or a real building → `false`, untouched | | | | | `identity.test.ts` › demo copies |

## Lists: filters, search, sorting, pagination, counts

| List | Filters (verified) | Search | Default order, tie-break | Pagination | Counts |
|---|---|---|---|---|---|
| Drive (`loadDrive` / `listDocuments`) | type; year (document date's calendar year, undated never match; year list = viewer's years, newest first); visibility and "Ke kontrole" (board; an owner's `vis`/`review` dropped by `driveFilters`); AND-combined | case-insensitive incl. Czech capitals, partial words, never across RLS — OK. **QA-01** diacritics, **QA-02** text, **QA-03** wildcards | `created_at desc, id desc` — OK | keyset 20: empty page; exactly 20 → no cursor; 21 → `[20, 1]`; 45 with 12 rows in one millisecond across the boundary → `[20, 20, 5]`, no repeats or gaps, equals SQL order; owner pages full after RLS; filter kept on every page; tampered cursor rejected | total / review / unpublished / failed match rows; owner total = what she sees; total follows filters |
| Inbox (`listRequests`) | status, category, both; owner only her own; board defaults to `open`, owner to all, `all` lifts | n/a (not specified) | `last_activity_at desc, id desc`; a new message moves to top — OK | keyset 20 with 15 tied timestamps → `[20, 20, 5]` = SQL order; owner 15 → one page; filters kept; **QA-04** tampered cursor | chips open + answered + closed = rows per viewer; unread per member (new request unread for every board member, read for author; colleague's reply unread for the other board member; author unread after board reply); status change alone does not mark unread (observed) |
| Announcements | "current on" (valid until today inclusive, or no end) for home; all on the tab | n/a | `published_at desc, id desc` on ties — OK | first 100 (drafts 50), no paging | — |
| Resolutions log | topic, year, since (MCP), "Zobrazit nahrazená" with link to the newer | **GAP-1** | meeting desc, numbers natural (`1, 2, 10`), undated last — OK | ≤ 500, no paging | home "latest decisions" confirmed only |
| Contracts | none (**GAP-2**) | — | nearest notice date, undated last — OK | ≤ 500 | — |
| Inspections | none (**GAP-2**) | — | performed on desc — OK | ≤ 500 | — |
| Deadlines | open only; due on or before (inclusive); with dismissed (board only); limit | — | `due_on asc, id asc` — OK | ≤ 500 | home "a dalších N" **QA-05** |
| Review queue | review status, or pending fields | — | oldest first | ≤ 200 | home badge = queue length (verified for the normal states) |
| Members | — | — | active first, joined first; **QA-09** ties | all | — |
| Invites | — | — | usable first, then newest | 50 newest | `countInvites` total / used |
| Units | — | — | natural label order (cs collator) | all | — |
| Conversations | own only | — | `last_message_at desc` (**GAP-3**: no tie-break) | 30 newest only (**GAP-3**) | — |
| MCP connections | own, active, buildings still a member of | — | `granted_at desc, id desc` | 100 | — |

## UI spot check (read-only, demo on :8792, persona Jana, owner)

Drive search answered through the running Worker: `výtah` 1, `VÝTAH` 1,
`vytah` 0 (QA-01), `revíze` 0, `kotel` 0 (QA-02), `%` 13 = every document
(QA-03), `smlou` 1. The placeholder reads "Hledat podle názvu…".

## Not tested, and why

- **HTTP layer of each action** (zod → guard → DAL): the guards and actions
  are covered by `tests/integration/*` and e2e; this matrix targets the DAL
  and RLS, where a guard bug would land (the X column uses forged viewers).
- **Retry of failed documents and extraction, upload confirm**: need the
  ingest pipeline fakes; covered by `tests/integration/documents.test.ts` and
  `extraction.test.ts`.
- **MCP over HTTP with real tokens** (audience, scopes, step-up, revoked
  grant): `tests/integration/mcp-oauth.test.ts`; not repeated.
- **Demo clone**: needs the seeded template; `tests/integration/demo.test.ts`.
- **Load-scale lists** (2 000 documents, 1 000 requests): page logic is
  proven with ties at the page boundary; volume belongs to `tests/load` (k6),
  which needs the user's OK.
- **Chat and drafted-reply retrieval filters**: canary suites in `tests/security`.

## Fix pass (2026-12-17)

Every defect above is fixed in the product; the failing tests now pass
unchanged except one assertion noted below. `pnpm test:qa`: **125 tests,
125 pass** (123 original + 2 added: an owner's text search never matches
what RLS hides from her; the status toast counts changed rows only).

| ID | Status | Commit | Migration / notes |
|---|---|---|---|
| QA-01 | fixed | `67e96e4` | Title compared as `lower(unaccent(title)) like` the folded input (no migration). |
| QA-02 | fixed | `67e96e4` | Text matched through `chunks.tsv` (`cs_simple`, every word as a prefix) under RLS; placeholder "Hledat podle názvu nebo textu…" restored. |
| QA-03 | fixed | `67e96e4` | `%`, `_` and `\` escaped before `like`; unit test `tests/unit/documents/drive-search.test.ts`. |
| QA-04 | fixed | `c9ece34` | Action answers `invalid`; `listRequests` returns an empty page for an undecodable cursor. |
| QA-05 | fixed | `bc717dd` | Home counts the "next 30 days" filter in SQL beside the first 8 rows. |
| QA-06 | fixed | `bc717dd` | Only rows whose status changed are audited and counted (toast). The test "status: only the board…" now expects `{ ok: true, changed: 1 }` instead of `{ ok: true }`: the result carries the count. |
| QA-07 | fixed | `bc717dd` | `20261217200000_obligation_due_set_by_board`: `obligations.due_on_set_by_board`, set by "Odložit…", kept by re-derivation. |
| QA-08 | fixed | `ab25dcd` | Only a resolution in force may replace another, never itself (typed `not_found`); `20261217200100_resolution_supersession_acyclic`: trigger refuses any cycle (`tests/db/registers.test.ts`). |
| QA-09 | fixed | `57768f9` | Member list and the board picker break ties on `id`. |
| m-21 (design) | fixed | `525d2d8` | A confirmed inspection closes older open `inspection_due` deadlines of the same equipment (`tests/integration/extraction.test.ts`). |
| GAP-1 | design fork | — | Resolution search: handled with the register UI in the design fix pass. |
| GAP-2 | design fork | — | Contract / inspection sort and filter: design fix pass. |
| GAP-3 | design fork | — | Conversation list pagination and tie-break: design fix pass. |
