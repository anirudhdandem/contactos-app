# Business Requirements Document — ContactOS

| Field | Value |
| --- | --- |
| Project name | ContactOS — Internal-First Lead Enrichment Platform |
| Document type | Business Requirements Document (BRD) |
| Version | 1.0 |
| Status | Draft for review |
| Owner | Founding team |
| Last updated | 2026-05-28 |

---

## 1. Executive Summary

ContactOS is a B2B contact-discovery platform that combines a **shared internal database** with a **waterfall of external data providers**. Teams upload lists of target companies, the system first matches them against the existing internal database, and only the genuinely missing companies are sent out to paid providers (Hunter, Snov, Apollo, Lusha, ProxyCurl, PeopleDataLabs, Crunchbase, Prospeo) in priority order. Every contact found anywhere — by upload or by external search — is stored in the shared database, so subsequent searches by any team become cheaper or free.

The product is positioned as a **cost-optimized contact-discovery layer**, not an outreach/CRM tool. The user explicitly does not reach out to contacts from within ContactOS today; the focus is reliable, deduplicated, source-attributed contact data.

## 2. Background & Problem Statement

Organizations doing outbound, recruiting, or business development repeatedly pay external data providers for the *same* contacts. There are three structural problems with the status quo:

1. **Redundant spend.** The same person at the same company is purchased over and over by different teams (and even by the same team) because there's no persistent cache.
2. **Provider lock-in.** A single provider has gaps. Switching, or using several, requires custom plumbing per provider.
3. **No source attribution / audit trail.** When a contact looks stale or wrong, there's no record of which provider produced it, what the confidence was, or when it was last verified.

ContactOS addresses all three with one architecture choice: **the team's own contact data, plus everything ever enriched through the platform, lives in a single internal database with provenance attached.** External calls are made only when the cache misses.

## 3. Business Objectives

| # | Objective | Measure of success |
| --- | --- | --- |
| O1 | Reduce per-team external API spend on contact discovery. | % of lookup rows resolved from the internal database without external API calls. Target: ≥ 40% after 30 days of usage. |
| O2 | Give teams a single source of truth for who exists at which company. | Number of companies and contacts persisted in the internal database; growth over time. |
| O3 | Eliminate provider lock-in. | Number of active providers per team; ability to disable any one provider without breaking the product. |
| O4 | Provide auditable provenance for every contact. | Every contact row stores source provider, confidence score, raw API response, and timestamp. |
| O5 | Make on-boarding take less than 10 minutes from sign-up to first enriched lookup. | Median time from registration to first lookup completion. |

## 4. Scope

### 4.1 In scope (v1)

- Account creation and team registration.
- Optional two-factor authentication (TOTP via authenticator app, or email-delivered code).
- Internal database management: bulk upload of company + contact CSVs.
- Lookup creation: CSV upload of target companies; automatic match against internal database; per-role contact-count selection (free-form role labels).
- Waterfall enrichment via seven providers, in fixed priority order, against only the companies that aren't already in the internal database.
- Background worker for enrichment with real-time progress reporting.
- Companies browser with search and contact detail views.
- Integration management: connect/rotate/disconnect API keys, with provider account/usage probing (credits used and remaining where the provider exposes it).
- Team-member management for routing/labeling.

### 4.2 Out of scope (v1)

- Outbound messaging or sequencing.
- CRM-like deal management.
- Lead scoring or routing rules beyond per-role labels.
- Multi-tenant data isolation at the contact level (v1 deliberately shares contact data globally — see §11.1).
- SAML / SSO.
- Mobile applications.

## 5. Stakeholders & Personas

| Persona | Goals | Primary screens |
| --- | --- | --- |
| **Team owner / admin** | Sign up the team, connect provider API keys, manage members, control the internal database. | Settings · Integrations · Team · Internal database |
| **Operator (SDR, recruiter, BizOps)** | Upload a list of target companies and walk away with contacts. | Lookups (list + new + detail) · Companies |
| **Read-only viewer** *(future)* | Browse the team's contacts without modifying anything. | Companies · Lookups (read-only) |

## 6. Functional Requirements

The requirements are written as user-facing capabilities. Each is tagged with the area of the product it belongs to. "MUST" requirements are blocking for v1; "SHOULD" are strong preferences; "MAY" are explicitly optional.

### 6.1 Authentication & accounts (AUTH)
- AUTH-1 (MUST). Users register with email + password + team name. Account creation also creates the team.
- AUTH-2 (MUST). Passwords must be at least 8 characters and stored as bcrypt hashes.
- AUTH-3 (MUST). Login returns a short-lived JWT access token and a refresh token.
- AUTH-4 (MUST). Users may enable 2FA via authenticator app (TOTP) or email. Backup codes are issued on enable.
- AUTH-5 (MUST). 2FA-protected logins require a code in addition to the password before the JWT is issued.
- AUTH-6 (MUST). Users can disable 2FA by re-confirming their password.

### 6.2 Internal database (DB)
- DB-1 (MUST). Authenticated users can upload a CSV containing one row per (company, contact). Optional contact columns make the contact half optional.
- DB-2 (MUST). The system accepts flexible column names (e.g. `Company Name` ≡ `company_name` ≡ `Company`) so users don't have to reshape their data.
- DB-3 (MUST). Companies are deduplicated by domain across the entire platform; contacts are deduplicated by `(company, lower(email))`.
- DB-4 (MUST). The upload returns a per-upload summary: rows processed, new companies, updated companies, new contacts, updated contacts, skipped (missing required fields).
- DB-5 (MUST). Imported contacts are tagged with `source_api = 'internal_upload'` so they are clearly distinguishable from externally-discovered ones.
- DB-6 (SHOULD). Browseable companies list with search by name or domain and a "with contacts only" toggle.

### 6.3 Lookups (LK)
- LK-1 (MUST). A lookup is the user-facing object that represents "find contacts for these companies."
- LK-2 (MUST). Creating a lookup uploads a CSV of target companies, gives the lookup a name and an optional description, and lets the user enter one or more roles (free-form text) with the desired number of contacts per role per company.
- LK-3 (MUST). On creation, the system attempts to match each uploaded company against the global companies table by domain. Companies that already have contacts in the internal database are flagged as "internal match" and do **not** trigger external API calls.
- LK-4 (MUST). The lookup detail view shows three counters: total companies in the lookup, already covered by the internal DB, and needing external search.
- LK-5 (MUST). A "Find more contacts (N)" action enqueues the unmatched companies for the external waterfall in the background worker.
- LK-6 (SHOULD). An override allows re-enriching companies that are already in the internal DB (default: do not).
- LK-7 (MUST). Lookup progress is visible in real time via polling.
- LK-8 (MUST). Lookups can be deleted; deletion removes the lookup record but **not** the companies and contacts that were collected (these stay in the global DB).

### 6.4 Integrations (INT)
- INT-1 (MUST). Teams connect each provider individually by pasting an API key.
- INT-2 (MUST). On connect, the system calls the provider's own account/usage endpoint to validate the key before storing. Invalid keys are rejected with the provider's error message.
- INT-3 (MUST). Stored API keys are encrypted at rest (AES-256-GCM with a server-side master key).
- INT-4 (MUST). Each integration card shows: connection status, plan name where available, credits remaining, credits used, credits limit, last refresh time.
- INT-5 (MUST). A "Refresh" action re-probes usage on demand.
- INT-6 (MUST). Each integration has an Active toggle. Inactive integrations are skipped in the waterfall.
- INT-7 (MUST). Connect modal includes a deep-link to the provider's API-keys page for self-service onboarding.
- INT-8 (SHOULD). Where the provider does not expose usage data publicly (Apollo, Lusha, Crunchbase), the UI states this explicitly rather than showing fake zeros.

### 6.5 Waterfall enrichment (WF)
- WF-1 (MUST). The waterfall order is: Hunter → Snov → ProxyCurl → Lusha → Datagma → Skrapp → Apollo → Prospeo.
- WF-2 (MUST). For each target company, providers are tried in order; the first one that returns a contact with an email wins.
- WF-3 (MUST). Providers that are not connected or are toggled inactive are skipped (logged with reason).
- WF-4 (MUST). For every step the waterfall records: provider name, status (success / failed / skipped), whether an email was found, whether a phone number was found, duration, and timestamp. This is stored on the contact's `enrichment_data` payload.
- WF-5 (MUST). On success, the resulting contact is upserted into the global contacts table and linked to the lookup via `lookup_companies`. Confidence score and source provider are persisted.
- WF-6 (MUST). The team that triggered the enrichment is recorded as `added_by_team_id` on the contact, even though contacts are globally readable.

### 6.6 Team management (TM)
- TM-1 (MUST). Team owners add members with name, role label, optional email.
- TM-2 (SHOULD). Members can be removed (no impact on already-stored contacts).

### 6.7 Companies browser (CB)
- CB-1 (MUST). All companies in the internal database are browseable, with pagination and search.
- CB-2 (MUST). Clicking a company opens a detail view with the full list of associated contacts and provenance information.

### 6.8 Settings (SET)
- SET-1 (MUST). Users can view their account email and team, and manage their 2FA configuration from a single settings page.

## 7. Non-Functional Requirements

| Category | Requirement |
| --- | --- |
| Performance | Lookup creation must return in < 2 seconds for CSVs up to 5,000 rows. External enrichment is async and not bound by this. |
| Throughput | The background worker must process at least 50 companies/minute against a typical provider mix. |
| Availability | API uptime target: 99.5% in v1. |
| Data durability | PostgreSQL with daily backups in production; volumes survive container restarts in development. |
| Security | All secrets at rest are encrypted (AES-256-GCM). JWT secrets are at least 32 characters; encryption master keys are 32 bytes (64 hex). |
| Privacy | API keys are never returned to the client after storage. |
| Observability | Structured logs (pino) with per-request `method/path/status/duration`. Worker logs per-job and per-step waterfall outcomes. |
| Rate limiting | Production-mode rate limits: 200 req/15 min global per IP; 20 req/15 min on auth routes. Disabled in development mode for ergonomics. |
| Browser support | Latest Chrome, Firefox, Safari, Edge. |

## 8. System Architecture

### 8.1 Component diagram

```
                ┌────────────────────────────────────────────────┐
                │                       Browser                  │
                │     Next.js 14 (App Router) · Tailwind · TS    │
                └────────────────────────┬───────────────────────┘
                                         │  HTTPS / JSON
                                         │  (Bearer JWT)
                ┌────────────────────────▼───────────────────────┐
                │              Express API (Node.js)             │
                │                                                │
                │  Routes:   /api/auth   /api/lookups            │
                │            /api/companies   /api/integrations  │
                │            /api/team   /api/health             │
                │                                                │
                │  Middleware: helmet · cors · JWT auth ·        │
                │              rate-limit · pino request log     │
                └──┬──────────────┬──────────────────────┬───────┘
                   │              │                      │
                   │              │                      │
        ┌──────────▼─────┐ ┌──────▼────────┐  ┌──────────▼─────────┐
        │  PostgreSQL    │ │     Redis     │  │ External providers │
        │  - users       │ │  - job queue  │  │  Hunter, Snov,     │
        │  - teams       │ │  - 2FA tokens │  │  Apollo, Lusha,    │
        │  - companies   │ │  - sessions   │  │  ProxyCurl, PDL,   │
        │  - contacts    │ │               │  │  Crunchbase        │
        │  - lookups     │ └───────┬───────┘  └──────────▲─────────┘
        │  - lookup_…    │         │                     │
        │  - integrations│         │                     │
        └────────▲───────┘         │                     │
                 │                 │                     │
                 │                 │                     │
                 │       ┌─────────▼─────────────────────┴────┐
                 │       │     Enrichment worker (Node)       │
                 └───────┤  BLPOP from Redis queue → process  │
                         │  → waterfall API calls →           │
                         │  → upsert companies + contacts     │
                         │  → update lookup progress          │
                         └────────────────────────────────────┘
```

### 8.2 Service breakdown

| Service | Process | Responsibility |
| --- | --- | --- |
| **Frontend** | `npm run dev` in `frontend/` (Next.js 14) | UI, client-side auth state (Zustand), API calls (axios) |
| **API** | `npm run dev` in `backend/` (Express + ts-node-dev) | Routing, authn/authz, validation, persistence, queueing |
| **Worker** | `npm run worker` in `backend/` | Consume enrichment jobs from Redis, run waterfall, write to DB |
| **Postgres** | Docker container (`contactos-postgres`) | Source-of-truth relational store |
| **Redis** | Docker container (`contactos-redis`) | Job queue (`lead-enrichment-queue`), short-lived auth state (2FA setup tokens, login tokens) |

### 8.3 Repository layout

```
contactos-app/
├── .env                       # single root env file (backend + frontend read from here)
├── docker-compose.yml         # Postgres + Redis for local dev
├── docs/
│   └── BRD.md                 # this document
├── backend/
│   ├── package.json
│   └── src/
│       ├── server.ts          # Express bootstrap
│       ├── config/            # env, db, redis, constants, loadEnv
│       ├── middleware/        # auth, cors, errorHandler, rateLimit, logging
│       ├── routes/            # *.routes.ts per resource
│       ├── controllers/       # request handlers
│       ├── services/          # business logic (auth, csv, campaign, company, lead, team, integration)
│       ├── api-integrations/  # one file per provider + waterfall + usage probes
│       ├── workers/           # queue-consumer + lead-enrichment.worker
│       ├── database/migrations/  # numbered .sql files, applied in order
│       └── utils/             # logger, response, errors, crypto, aws
└── frontend/
    ├── package.json
    ├── next.config.js         # loads root .env
    └── (Next.js App Router tree)
        ├── app/(auth)/        # login, verify-2fa
        ├── app/(dashboard)/   # dashboard, campaigns (= Lookups), companies, database, team, integrations, settings
        ├── components/        # common, auth, layout, campaigns, companies, team, integrations, stats
        ├── hooks/             # useAuth, useFetch
        ├── lib/               # api-client, utils, constants, csv-parser, validation
        ├── store/             # authStore (zustand)
        └── types/             # shared TS interfaces
```

### 8.4 Data model (entity relationships)

```
users ──owns──► teams ──has many──► team_members
                  │
                  │ has many ───► api_credentials (integration keys + usage)
                  │
                  │ has many ───► lookups ──┐
                                            │
                                            │ each lookup is associated with N companies
                                            │
                          ┌─────────────────▼──────────────────┐
                          │         lookup_companies           │
                          │   (lookup_id, company_id,          │
                          │    matched_from_internal: bool)    │
                          └───────────────┬────────────────────┘
                                          │
                                  many-to-many
                                          │
                  ┌───────────────────────▼──────────────────────────────┐
                  │                    companies  (GLOBAL)               │
                  │  pk id  ·  name  ·  url  ·  domain (unique)          │
                  │  segment  ·  industry  ·  metadata  ·  timestamps    │
                  └───────────────────────┬──────────────────────────────┘
                                          │
                                          │ has many
                                          │
                  ┌───────────────────────▼──────────────────────────────┐
                  │                    contacts   (GLOBAL)               │
                  │  pk id  ·  company_id (fk)  ·  name  ·  title        │
                  │  email  ·  phone  ·  linkedin_url                    │
                  │  source_api  ·  confidence_score  ·  enrichment_data │
                  │  added_by_team_id (fk teams)  ·  timestamps          │
                  └──────────────────────────────────────────────────────┘
                  unique index: (company_id, lower(email)) where email is not null

queue_jobs        (per-lookup background processing state)
lookup_role_selections  (per-lookup role/count requests)
```

**Why companies and contacts are global (and not team-scoped)** — see §11.1.

### 8.5 Key technical choices

| Decision | Rationale |
| --- | --- |
| Next.js 14 App Router | First-class TypeScript, route groups, file-based routing, mature ecosystem. |
| Express on Node 18+ | Smallest viable HTTP server; no surprises for an early-stage product. |
| PostgreSQL | Relational integrity (lookups ↔ companies ↔ contacts), JSONB for enrichment payloads, unique partial index for email dedup. |
| Redis | Reliable BLPOP-based queue, plus low-friction short-lived storage for 2FA tokens. |
| Single global contacts table | Maximizes cache reuse; matches the product positioning that the team values shared discovery. |
| AES-256-GCM for API keys | Authenticated encryption; rotates server-side without re-prompting users for keys. |
| ts-node-dev for dev | Fast feedback loop, transpile-only mode avoids re-typechecking on every save. |
| Root `.env` file | Single source of truth read by both backend and Next.js; no drift between two `.env`s. |

## 9. End-to-End Flow

### 9.1 First-time setup (team owner)

1. Visit `/login` → click "Create one" → submit email + password + team name.
2. Backend creates a `users` row, a `teams` row (owner = this user), issues access + refresh JWTs.
3. Frontend persists tokens in Zustand (localStorage) and redirects to `/dashboard`.
4. Owner navigates to `/integrations` and, for each provider they want to use:
   a. Clicks "Connect" → modal opens with a deep-link to that provider's API-keys page.
   b. Pastes the key.
   c. Backend calls the provider's account/usage endpoint to validate; on success encrypts and stores the key, persists initial usage stats.
5. Owner navigates to `/database` and uploads their existing internal CSV (companies + contacts).
6. Backend parses the CSV with flexible column matching, opens a transaction, upserts each company by domain, upserts each contact by `(company, email)`, returns a summary.

### 9.2 Running a lookup

```
User                Frontend                    API                       Worker             Redis      Providers
 │                     │                         │                          │                  │            │
 │ click "New lookup"  │                         │                          │                  │            │
 │ + upload CSV        │                         │                          │                  │            │
 ├────────────────────►│                         │                          │                  │            │
 │                     │ POST /api/lookups       │                          │                  │            │
 │                     ├────────────────────────►│                          │                  │            │
 │                     │                         │ parse CSV                │                  │            │
 │                     │                         │ store CSV (S3 or local)  │                  │            │
 │                     │                         │ tx:                      │                  │            │
 │                     │                         │   insert lookup row      │                  │            │
 │                     │                         │   upsert each company    │                  │            │
 │                     │                         │   write lookup_companies │                  │            │
 │                     │                         │     with matched_from_   │                  │            │
 │                     │                         │     internal = true/false│                  │            │
 │                     │                         │   queue_jobs row(pending)│                  │            │
 │                     │ 201 + lookup            │                          │                  │            │
 │                     ◄─────────────────────────┤                          │                  │            │
 │                     │ navigate /campaigns/:id │                          │                  │            │
 │                     │                         │                          │                  │            │
 │ "Find more (N)"     │                         │                          │                  │            │
 ├────────────────────►│ POST /lookups/:id/      │                          │                  │            │
 │                     │      process            │                          │                  │            │
 │                     ├────────────────────────►│                          │                  │            │
 │                     │                         │ select companies in this │                  │            │
 │                     │                         │ lookup that have NO      │                  │            │
 │                     │                         │ contacts yet             │                  │            │
 │                     │                         │ LPUSH job to             │                  │            │
 │                     │                         │ lead-enrichment-queue    ├─────────────────►│            │
 │                     │                         │ update lookup→processing │                  │            │
 │                     │ 200 {enqueued, skipped} │                          │                  │            │
 │                     ◄─────────────────────────┤                          │                  │            │
 │                     │                         │                          │                  │            │
 │                     │  poll progress every 3s │                          │                  │            │
 │                     ├────────────────────────►│                          │                  │            │
 │                     │                         │                          │ BLPOP            │            │
 │                     │                         │                          ├─────────────────►│            │
 │                     │                         │                          │ job              │            │
 │                     │                         │                          ◄─────────────────┤             │
 │                     │                         │                          │ for each company:│            │
 │                     │                         │                          │  Hunter ──────────────────────►
 │                     │                         │                          │  ◄──────────────────────────  │
 │                     │                         │                          │  (if no email) Snov ──────────►
 │                     │                         │                          │   ... etc.                     │
 │                     │                         │                          │ upsert company   │            │
 │                     │                         │                          │ upsert contact   │            │
 │                     │                         │                          │ update lookup_   │            │
 │                     │                         │                          │ companies        │            │
 │                     │                         │                          │ update queue_job │            │
 │                     │ 200 {progress}          │                          │ processed++      │            │
 │                     ◄─────────────────────────┤◄─────────────────────────┤                  │            │
 │                     │                         │                          │                  │            │
 │                     │                         │  job complete            │                  │            │
 │                     │                         │  lookup → complete       │                  │            │
 │                     │                         │  poll observes terminal  │                  │            │
 │                     │                         │  status → stops polling  │                  │            │
```

Concrete user-visible result: the lookup detail page goes from "Need external search: 7" → "Need external search: 0" as the worker advances, and the contacts table for each affected company fills in.

### 9.3 Browsing results

- `/companies` shows every company that the global database has ever seen, with a contact count.
- Clicking a company shows all its contacts, who added each one, which provider produced each one, and the raw API response for audit.

### 9.4 Authentication state machine

```
                 register / login
                       │
                       ▼
           ┌──────► [unauthenticated]
           │           │  POST /api/auth/login
           │           ▼
           │     check password
           │           │
           │     2FA enabled? ────no──► issue JWT ─────────► [authenticated]
           │           │ yes                                       ▲ │
           │           ▼                                           │ │ POST /auth/logout
           │     store tempToken in Redis (TTL 5m)                 │ │ or 401 from any API
           │     return { twoFARequired, twoFAMethod, tempToken }  │ ▼
           │           │                                           │ [unauthenticated]
           │           ▼
           │     [pending-2fa] ─── POST /api/auth/2fa/verify-login
           │           │
           │     code matches stored TOTP? ───no──► reject ──┐
           │                       │ yes                     │
           └──── [unauthenticated]◄┘                         │
                                                             ▼
                                                       issue JWT
                                                             │
                                                             ▼
                                                       [authenticated]
```

## 10. Integration Requirements

| Provider | Auth | Account/usage endpoint used | Credits visible? |
| --- | --- | --- | --- |
| Hunter.io | API key | `GET /v2/account` | Yes (used / available / plan / reset date) |
| Snov.io | OAuth token used as API key | `GET /v1/get-balance` | Balance only |
| ProxyCurl | Bearer token | `GET /credit-balance` | Remaining only |
| Lusha | API key | `GET /company?domain=…` (cheap probe) | Validation only |
| Datagma | API key | `GET /v8/companyInfo` (cheap probe) | Validation only |
| Skrapp.io | API key | `GET /api/v3/profile` | Yes (used / remaining / plan) |
| Apollo.io | API key | `GET /v1/auth/health` | Validation only |
| Prospeo | API key (`X-KEY` header) | `GET /account-information` | Yes (used / remaining / plan / renewal date) |

The platform must degrade gracefully when a provider does not return usage data: the integration card states this explicitly rather than fabricating zeros.

## 11. Privacy & Compliance Considerations

### 11.1 The "global contacts" decision

In v1, every contact discovered through the platform is added to a single shared table that is readable by every team. This was chosen explicitly to maximize the value of the shared cache. Consequences and mitigations:

- **Risk**: a team that uses ContactOS reveals their target list to other teams through the implicit "matched in internal DB" signal.
  *Mitigation*: the lookup-list of one team is never exposed to another team; only company-level entries in the contacts table are shared.
- **Risk**: contact data may include personal data under GDPR/CCPA.
  *Mitigation*: a v2 right-to-be-forgotten endpoint will be required before shipping to EU customers. Contact rows store provenance so any takedown can be audited.

### 11.2 At-rest secrets

- Provider API keys: AES-256-GCM encrypted, master key in the root `.env` (`ENCRYPTION_KEY`, 32 bytes / 64 hex).
- User passwords: bcrypt with salt.
- 2FA secrets: encrypted by the same path before storage.
- Backup codes: encrypted before storage; presented once.

### 11.3 In-transit

All client-API and API-provider traffic is HTTPS in production. JWTs are sent in the `Authorization: Bearer` header.

## 12. Assumptions

- A team will provide its own provider API keys; the platform does not purchase credits on behalf of teams.
- Postgres and Redis run in the same private network as the API in production.
- The waterfall priority order is acceptable as a static default in v1; manual reordering is a v2 enhancement.
- AWS S3 is available for production CSV storage; local-disk fallback is for development only.

## 13. Constraints

- Five-minute Anthropic prompt cache and 10-minute request timeout — not relevant here, but documented because the development environment used Claude Code.
- The Hunter.io free tier caps domain searches; testing must use a paid key for sustained load.
- Apollo.io and Lusha do not expose credit-balance APIs publicly, so live "credits remaining" widgets are limited to the providers that do.

## 14. Risks & Mitigations

| # | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| R1 | A misbehaving provider returns slow/timeout responses, blocking the worker. | Medium | Medium | 15–20s per-call timeouts; per-step failure logged; waterfall advances on failure rather than retrying. |
| R2 | Customers leak their API key into the wrong tenant. | Low | High | Keys are encrypted, never returned to the client; rotate via the UI's "Rotate" action. |
| R3 | Global contacts pool conflicts with a customer's privacy posture. | Medium | High | Documented in §11.1; per-team scoping is a known v2 pivot (single table column + index change). |
| R4 | ts-node-dev development-only restart loops on file uploads. | Resolved | n/a | Upload directory moved outside the watch tree; ignored explicitly. |
| R5 | Stuck jobs after worker crash leave lookups in "processing" forever. | Low | Medium | Worker idempotency through unique indices; v2 will add a janitor that times-out stuck jobs. |
| R6 | Rate-limited by the provider during a large lookup. | Medium | Low | Per-step error captured into `waterfall_path`; UI shows it; team can disable the affected integration and retry. |

## 15. Roadmap (post-v1)

| Phase | Capability |
| --- | --- |
| v1.1 | Per-team contact-visibility flag (toggle global-share off). Stuck-job janitor. CSV export of contacts at the company level. |
| v1.2 | Configurable waterfall order per team (drag-to-reorder). Per-provider cost analytics. |
| v1.3 | Webhook out: notify on lookup completion. API token issuance for read-only programmatic access. |
| v2.0 | Optional outreach module (separate document). |

## 16. Acceptance Criteria for v1 ship

1. A new team owner can sign up, connect at least one provider, upload an internal CSV, create a lookup of 100 companies, and see contacts populate on the lookup detail page within 5 minutes of starting the lookup.
2. Companies whose domain matches an existing record in the internal database are flagged "Internal match" on the lookup detail page and are excluded from the external waterfall by default.
3. The same contact (by company + email) added twice through any path produces exactly one row in the `contacts` table.
4. Every contact row has a non-null `source_api` value and a parseable `enrichment_data` payload that includes the waterfall path.
5. Disconnecting a provider in the UI removes it from the next lookup's waterfall.
6. The application passes `tsc --noEmit` on both backend and frontend and `next build` on the frontend.

## 17. Glossary

| Term | Meaning |
| --- | --- |
| **Lookup** | The user-facing object representing a request to find contacts for a list of companies. Internally stored in the `lookups` table. (Was called *Campaign* in earlier drafts.) |
| **Internal database** | The shared, deduplicated set of `companies` and `contacts` rows persisted by the platform across all lookups and uploads. |
| **Waterfall** | The fixed-order sequence of external data providers tried for one company; first provider that returns a contact with an email wins. |
| **Internal match** | A lookup company whose domain already maps to a record in the global `companies` table that has at least one `contacts` row. |
| **Source provider** | The data provider that produced a given contact, recorded as `source_api` on the contact row. |
| **Provenance** | The combination of source provider, confidence score, raw API response, and timestamp stored alongside every contact so that the contact's origin is auditable. |
