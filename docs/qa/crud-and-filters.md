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

## Rerun (2026-12-17, `feat/build` at `7ae4832`)

Independent rerun after the fix pass (`617af5e..7ae4832`), report only: no
product code changed. Same rules as the first pass (own database
`pamet_domu_qa`, real data layer as `app_user`, rows seeded as the owner).

**Result:** `pnpm test:qa` — 16 files, **170 tests: 157 pass, 13 fail**. The
131 tests that existed at `7ae4832` (123 first pass + 8 added by the fix
pass) all pass; the 39 tests added by this rerun are 26 passing checks and
13 failing tests that pin the 7 new defects QA-10…QA-16 (each fails on the
defective result, not on setup).

**Original tests not weakened.** `git diff 617af5e HEAD -- tests/qa` shows,
for the first-pass files, only: `deadlines.test.ts` "status: only the board…"
`{ ok: true }` → `{ ok: true, changed: 1 }` (stricter: the result now carries
the count) plus one added QA-06 test; `documents.test.ts` one added QA-02 test;
`identity.test.ts` a wrapper that unwraps the new `createBuilding` result
(throws on `ok: false`, so a refused creation still fails the test). Every
QA-01…QA-09 `it` body and its expectation is byte-identical to `617af5e`.
The fix pass added `resolution-search.test.ts` (GAP-1) and
`conversation-pages.test.ts` (GAP-3).

### Existing rows, rerun

| ID | First pass | Rerun | Evidence (rerun) |
|---|---|---|---|
| QA-01 | defect | **fixed** — `vytah`, `VYTAH`, `Výtahu`, `vyt`, `simek`, `ŠIMEK`, `revíze`, `sklepu` find the titles; the text side folds too (`provozuschopny`, `PROVOZUSCH`) | `documents.test.ts` QA-01; `search-rerun.test.ts` › "rerun: drive search folds…" |
| QA-02 | defect | **fixed** — text matched as word prefixes under RLS; owner never matches hidden text | `documents.test.ts` QA-02 |
| QA-03 | defect | **fixed** — `%`, `100%`, `_`, `\`, `c:\dok` literal | `documents.test.ts` QA-03; `search-rerun.test.ts` |
| QA-04 | defect | **fixed** for undecodable cursors; a decodable cursor at year 0000 is a database error → **QA-15** | `inbox.test.ts` QA-04; `cursor-rerun.test.ts` |
| QA-05 | defect | **fixed** — N counted in SQL per audience: board 37 → 8 + "a dalších 29" (overdue, board-only, pending, day 30 included; day 31, done, dismissed, rejected excluded); owner 28 → 8 + 20 | `deadlines.test.ts` QA-05; `deadlines-rerun.test.ts` |
| QA-06 | defect | **fixed** | `deadlines.test.ts` QA-06 |
| QA-07 | defect | **fixed** — the postponed date survives confirm, reset, reject, reset of other fields. Observed (spec question, not a defect): a later *edit* of the extracted "next inspection" no longer reaches the postponed deadline (the flag never clears). Not fixed for demo copies → **QA-14** | `deadlines.test.ts` QA-07; `deadlines-rerun.test.ts` |
| QA-08 | defect | **fixed** (no cycle, self → `not_found`). Two opposite decisions in parallel deadlock (each locks the other's row) rather than forming a cycle; the trigger is the backstop. New: undoing a supersession leaves the chunks flagged → **QA-16** | `registers.test.ts` QA-08; `supersession-rerun.test.ts` |
| QA-09 | defect | **fixed** | `identity.test.ts` QA-09 |
| GAP-1 | gap | **built** — every word in number / title / text, any order, case-insensitive, RLS holds; but diacritic-sensitive → **QA-10**, LIKE wildcards → **QA-11** | `resolution-search.test.ts`; `search-rerun.test.ts` |
| GAP-2 | gap | **built** — contracts: show (notice ≤ 60 days, auto-renewal, pending) and sort (notice, end, supplier `cs` collation, yearly price), ties by supplier then id; inspections: equipment and state filters, sort by next due. Pure views over the ≤ 500 RLS rows | ext `tests/unit/registers/views.test.ts` (read, not repeated) |
| GAP-3 | gap | **built** — keyset `(last_message_at desc, id desc)`, ties walked once, a cursor never opens someone else's history, undecodable cursor → no rows | `conversation-pages.test.ts`; year-0000 cursor → **QA-15** |
| m-21 | design | fixed (not re-walked: covered by `tests/integration/extraction.test.ts`) | — |

### New defects

| ID | Severity | Entity / list | Defect | Test (`tests/qa/…`) |
|---|---|---|---|---|
| QA-10 | Medium | Resolutions log search | Diacritic-sensitive: `listResolutions` uses Prisma `contains` (ILIKE). `kolarne` misses "v kolárně", `sklepe` "ve sklepě", `prispevek fondu` "Příspěvek do fondu oprav". The schema's own comment says "diacritics and case ignored"; the drive was fixed for the same defect (QA-01) in the same pass. UI on :8792 (demo, Jana): `kouření` 1, `KOUŘENÍ` 1, `koureni` 0; `zákaz` 1, `zakaz` 0. | `search-rerun.test.ts` › "QA-10 resolutions search is diacritic-sensitive" (3 tests) |
| QA-11 | Low | Resolutions log search | `%` and `_` are LIKE wildcards (as QA-03 was in the drive): `%` lists every resolution, `k_la` matches "Kola". No leak (RLS holds). UI: `?q=%` → all 19 resolutions Jana may see. | `search-rerun.test.ts` › "QA-11 resolutions search treats % and _ as LIKE wildcards" (2 tests) |
| QA-12 | Low | Drive search | The title side is one phrase (`unaccent(title) like '%<input>%'`); only the text side splits words. Two title words in another order or not adjacent find the document only if its text holds both: `smlouva vytahu` misses "Smlouva o servisu VÝTAHU"; a document without text (failed scan, upload in progress, scan awaiting transcription) is unfindable that way (`sklepu revize` → "Revize elektroinstalace sklepů"). The resolutions search of the same pass requires every word in any order. UI (demo): `prosinec 2025` 3 documents, `2025 prosinec` 1. | `search-rerun.test.ts` › "QA-12 drive title search is an exact phrase" (2 tests) |
| QA-13 | Low | Building creation cap | `app.create_building` counts the user's buildings of the last day, then inserts, with no lock: two concurrent creations at four buildings both pass → six. The action's per-user rate limit is the only other bound (Workers rate limits are per location, eventually consistent). Security review M1's cap is a best effort under concurrency. | `building-cap.test.ts` › "QA-13 the daily building cap does not hold for concurrent requests" |
| QA-14 | Medium | Demo copies ← review | The clone moves `obligations.due_on`, `inspections.next_due_on`, `contracts.next_notice_on` by the days since the story date (M-11) but copies `extracted_fields.value_json` unchanged; any review action in the copy re-derives the document's registers from those fields, so the moved dates jump back to the template's. The template keeps the November gas report in review so the visitor confirms it (brief § 9): its two defect deadlines (2027-01-31 in the template) and next inspection then land `today − 2026-11-15` days early — 32 days today, overdue within weeks. (Also: the clone does not copy `obligations.due_on_set_by_board`, added after the clone function; the template has no postponed deadline today.) | `demo-rederive.test.ts` › "QA-14 a review action in a demo copy undoes the clone's date shift" |
| QA-15 | Low | Drive / inbox load-more, Ask history (and MCP `list_documents`, same decoder) | A cursor that decodes (`z.iso.datetime()` accepts year 0000) but names an instant Postgres cannot hold ("date/time field value out of range", 22008) raises a database error instead of an empty page or `invalid`; the UI shows the generic failure (no stack). Crafted input only; cf. QA-04. | `cursor-rerun.test.ts` › "QA-15 a cursor at year 0000…" (3 tests) |
| QA-16 | Medium | Resolutions supersession → answers | "Ano, nahrazuje" sets `superseded_by_id` and marks the old resolution's chunks `superseded` (answers label and down-weight them, ADR 0009). When the new resolution stops existing (the board rejects one of its key fields; re-derivation deletes it; the FK sets the link null), the log shows the old resolution in force again, but nothing clears its chunks' flag: answers keep calling an in-force rule superseded. | `supersession-rerun.test.ts` › "QA-16 a resolution back in force keeps its chunks marked superseded" |

### Matrix and lists: rerun deltas

Rows not listed are unchanged and still pass (131 existing tests).

| Where | Rerun observation | Evidence |
|---|---|---|
| Buildings › Create | One after another: five, the sixth `rate_limited`; concurrent → **QA-13** | `building-cap.test.ts` |
| Drive (DB-owned `created_at`) | 45 uploads through `createUpload` in parallel: the trigger set every time (several share one millisecond); pages `[20, 20, 5]`, each once, equal to SQL `created_at desc, id desc`. `created_at` is `timestamptz(3)`, so the millisecond cursor is exact | `server-time-pages.test.ts` |
| Inbox (DB-owned `last_activity_at`) | 45 requests through `createRequest` in parallel: `[20, 20, 5]`, each once, SQL order | `server-time-pages.test.ts` |
| Drive / inbox / Ask cursors | A far-future cursor pages from the newest row under RLS (no error); year 0000 → **QA-15** | `cursor-rerun.test.ts` |
| Resolutions log | search: **QA-10**, **QA-11** | `search-rerun.test.ts` |
| Home "Do 30 dní" | real count per audience (see QA-05 above) | `deadlines-rerun.test.ts` |
| Deadlines › Postpone | survives re-derivation in a real building; not in a demo copy (**QA-14**) | `deadlines-rerun.test.ts`, `demo-rederive.test.ts` |
| Supersession | **QA-16** | `supersession-rerun.test.ts` |
| Draft reply retrieval (B-2) | Read: the audience filter in `hybridSearchSql` repeats the owners' RLS predicate on chunks (published, `owners` or the author's units); board author → everything; former member or deleted account → owners' documents only; `includeHidden` marks each source `recipientVisible`. Consistent with `chunks_select`; not re-run (needs embeddings and a budget) | ext `tests/security/unit-letters.test.ts`, `canary-draft.test.ts` |
| Demo fair use | Recycling only of copies older than 30 minutes and `demo_full` when the cap is still reached: read in `20261217100200`, covered by ext `tests/integration/demo.test.ts` (pamet_domu_test, not run here); `/api/demo/start` maps the hint to `demo_full`, the landing shows it | ext |

Observations (no defect filed):

- **Inspections calendar**: the "latest" inspection of an equipment is the
  first row of `performed_on desc` with no tie-break; two inspections of one
  equipment on one day (two lifts inspected together — the equipment enum has
  one `lift`) collapse into one row whose next due date is heap order, and
  the other lift's due date never shows. A spec question (one row per lift)
  more than an ordering bug.
- **Announcements**: drafts and direct posts get `published_at` from the
  database clock (trigger), a published draft from the Worker's clock
  (`new Date()` in `publishAnnouncement`); with clock skew the two could
  sort out of order. Not observable locally.
- **QA suite hygiene**: `identity.test.ts` › "purge deletes only expired
  copies" leaves one live `demo_copies` row per run (6 in `pamet_domu_qa`
  now); once more than 50 have expired, `listExpiredDemoCopies(50)` (oldest
  first) may no longer contain the test's fresh row. Purge them now and
  then, or delete the row in the test.

### UI spot check (rerun, read-only, demo on :8792, persona Jana, owner)

Drive: `výtah` / `vytah` / `VYTAH` 8 documents (title or text), `%` 0, `_` 0,
`smlouva výtahů` 4, `výtahů smlouva` 4 (the text side carries it),
`prosinec 2025` 3, `2025 prosinec` 1 (QA-12), `hasicich` 1. The placeholder
reads "Hledat podle názvu nebo textu". Resolutions: `balkon` 2, `kouření` 1,
`koureni` 0 (QA-10), `zákaz` 1, `zakaz` 0, `%` 19 = all (QA-11). The board's
review flow in a copy (QA-14) was not clicked: it writes to the reviewer's
database.

### Not tested in the rerun, and why

- **Demo clone fair use against a seeded template** and the e2e demo spec:
  `tests/integration/demo.test.ts` runs on `pamet_domu_test`, reserved for
  the security reviewer in this session; QA-14 builds its own template in
  `pamet_domu_qa` instead.
- **Draft-reply retrieval end to end**: needs the embedder and a reserved
  budget; read against RLS (above), canaries in `tests/security`.
- **Contract / inspection views in the browser**: owners do not see
  contracts and the persona switch to the board writes to the reviewer's
  database; the views are pure functions with unit tests.
- **Load-scale lists** and **MCP over HTTP**: as in the first pass.

## Final fix pass (2026-12-17)

Engineer's status for the rerun's defects. `pnpm test:qa`: **170 tests,
170 pass**. One QA test was changed because the product decision behind
it changed (noted in the table); no other QA test was touched.

| ID | Status | Commit | Migration / notes |
|---|---|---|---|
| QA-10 | fixed | `a03a64e` | The resolutions search folds case and diacritics like the drive: `lower(unaccent(concat_ws(' ', number, title, text)))` must contain every folded word (`resolutionMatches`, `src/server/dal/registers.ts`). |
| QA-11 | fixed | `a03a64e` | `%`, `_` and `\` are escaped in both searches (`likeWords`, `src/server/dal/search.ts`, shared by drive and resolutions; at most 8 words). |
| QA-12 | fixed | `a03a64e` | The drive's title side requires every word in any order (`bool_and(… like …)` over the words); the text side is unchanged. |
| QA-13 | fixed | `157928f` | `20261217300000_create_building_lock`: `app.create_building` takes a per-user transaction advisory lock before it counts, so concurrent creations serialise and the sixth answers the cap. |
| QA-14 | fixed (cause removed) | `3583be6` | `20261217300200_demo_dates_as_cited`: a copy no longer shifts any document-derived date, so re-derivation has nothing to undo. Confirmed deadlines already past on the clone day are copied as done on their due day, except an `inspection_due` that a newer report in review settles (the gas revision of 18. 11. 2026, which the demo's "Ke kontrole" step closes). **Test changed:** `demo-rederive.test.ts` asserted the shifted dates survive a review action; it now asserts the cited dates (2026-11-18) before and after it, since there is no shift any more. The clone also copies `due_on_set_by_board` now. |
| QA-15 | fixed | `a03a64e` | The keyset cursor's instant must be in or after the year 2000 (`CursorSchema`, `src/server/dal/documents.ts`, shared by drive, inbox, Ask history and MCP `list_documents`); an earlier one is undecodable, so `invalid` / an empty page. |
| QA-16 | fixed | `4347555` | `20261217300100_resolution_back_in_force`: an `AFTER UPDATE OF superseded_by_id` trigger clears the chunks' `superseded` flag when the link goes null, unless another superseded resolution of the same document still covers those chunks. |

Also from the rerun's observation on QA-07 (a later edit of "next
inspection" not reaching a postponed deadline): unchanged by design — the
board's postponed date wins until the board changes it again. Recorded,
not a defect.
