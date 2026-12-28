# Requirements

## Functional Requirements

| ID | Requirement | Status |
| --- | --- | --- |
| **FR-1** | **Personal Collection CRUD**: Read, add, delete, and bulk-upsert subject (`contentType=2`) and episode (`contentType=7`) statuses scoped by `customerId` in `anime_collection_status`. | Implemented |
| **FR-2** | **Per-Anime Preferences**: Read (single, filtered, all, bulk) and upsert `preferredFileName`, `preferredFolderPath`, `nsfwFolder`, and `preferredSubtitle` keyed by `aksSubjectId` in `anime_preferences`. | Implemented |
| **FR-3** | **Filename Keywords**: List all keywords sorted longest-first, fetch per-anime keywords, and replace keyword sets atomically during preference upsert in `anime_file_keywords`. | Implemented |
| **FR-4** | **Pure-HTTP Mikanani RSS Matching**: Fetch RSS XML via `POST /api/downloads/torrent/mikanani`, extract episode numbers (including CJK numerals, `SxxEyy`, `[NN]`, `★NN★`), convert torrent URLs to magnet URIs, and enrich matches from `anime_file_keywords` + `anime_preferences`. | Implemented |
| **FR-5** | **Generic OIDC & Identity Mapping**: Verify `Authorization: Bearer <jwt>` against any standard OIDC discovery/JWKS endpoint (`EdDSA`/`RS256`/`ES256`), resolve `(issuer, subject)` → stable `customerId` via `identity_links` (with `OIDC_BOOTSTRAP_LINKS` for legacy `60000215`), and expose `GET /api/me`. | Implemented |
| **FR-6** | **Health & Discovery Endpoints**: Expose public `GET /health` (reporting DB connectivity) and `GET /` (service metadata and active endpoint list). | Implemented |

## Non-Functional Requirements

| ID | Requirement | Target / Mechanism |
| --- | --- | --- |
| **NFR-1** | **Zero Runtime AKS Coupling** | AHS stores only opaque `aksSubjectId` / `aks_ep_*` strings; zero HTTP calls to AKS, zero `AKS_*` env vars. |
| **NFR-2** | **Zero Local Filesystem I/O** | No `fs`, `path` scanning, local uploads, or SSL cert files; all local file operations live in clients (`AnimeReactDownloadHelper`, future native apps). |
| **NFR-3** | **Serverless Lifecycle Safety** | `app.js` exports Express handler without `listen()` or `process.exit()`; Mongoose connection cached on `globalThis`; DB failures return HTTP `503 DB_UNAVAILABLE`. |
| **NFR-4** | **Fail-Closed Production Auth** | When `NODE_ENV=production` and `OIDC_ISSUER` is unset, all `/api/*` routes return `503 AUTH_NOT_CONFIGURED`; invalid/expired tokens return `401`. |
| **NFR-5** | **Legacy Compatibility** | Existing numeric `customerId` (`60000215`) queries match both Number and String forms via `customerIdQuery()`, and legacy aliases `POST /api/anime/:id/update` and `POST /api/collection/anime/localized/add` remain active. |
