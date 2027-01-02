# ADR 0004 — Cour Mobile BFF, Watch Progress Isolation (`statusType=52`), Reusable OAuth Sync & Performance Engineering

- **Status**: Accepted & Implemented (2026-12-30)
- **Context**: Building the native iOS **Cour** app on top of AHS + AKS required:
  1. Per-episode watch progress without corrupting ADH's download progress (`statusType=51`).
  2. Strict collection invariants (`statusType=65`) and unified whole-season watch status (`statusType=50`).
  3. Bidirectional external tracker sync (launching with Trakt, extensible to Bangumi / AniList / MAL / Simkl) without embedding third-party secrets on mobile devices.
  4. Fast mobile BFF latency over Vercel Serverless + MongoDB Atlas + OCI AKS.

## Decisions

### 1. Strict `statusType` Isolation & Watch Status Reconciliation
- **`statusType = 51` (ADH Download State)**: Strictly owned by ADH (`0` none, `1` preferred subtitle, `4` non-preferred). Never written by watch actions, skipped by `getCustomerWatchCollection()` (avoiding scanning ~4,000+ download rows during Cour reads), and only surfaced in `GET /api/app/anime/:id` / `POST /api/app/progress/download` when `req.auth.isAdmin === true`.
- **`statusType = 52` (Cour Watch Progress)**: Dedicated episode watch record (`contentType=7`):
  - `status = 1`: fully watched (`watched: true, progress: 100`).
  - `status = 2` with `context: '{"progress": <1..99>}'`: half-watched partial playback progress (imported from Trakt `/sync/playback/episodes`).
  - `status = 0`: unwatched.
- **`statusType = 65` (Strict Collection Contract)**: `collected = true` strictly requires an explicit `statusType=65, status=1` row across **both** `/api/app/library` and `GET /api/collection` (`exportCustomerCollection()` filters `collected === true` by default unless `?includeUncollected=true`). Soft-uncollect (`POST /api/collection/anime/uncollect` or `DELETE /api/collection/anime` with `mode: "soft"`) writes `statusType=65, status=0` without deleting watch history, and `syncDispatcher.pullFromProvider()` respects `collected === false` tombstones so Trakt sync never resurrects explicitly removed anime. `scripts/backfill-collection-status65.js` backfilled legacy gaps.
- **Unified `watchStatus` (`deriveUnifiedWatchStatus`)**: Reconciles explicit `statusType=50` with actual episode progress (`statusType=52`), honoring explicit Dropped (`-1`), promoting fully-watched shows (`watchedCount >= totalEpisodes`) to Completed (`1`), and promoting in-progress/partially-watched shows out of Not Watched (`0`) to Following (`2`) or Waiting/Catch-up (`3`).
- **Per-Episode `aired` Flag & Season Backfill**: `computeEpisodeAiredMap()` infers `aired: true` for finished seasons and sparse-date earlier episodes (preventing Season 2 `ep 13..24` or missing-date episodes from graying out), and `POST /api/app/progress/season` (`watchStatus = 1`) automatically fetches and marks all aired main episodes when `episodeIds` is empty (e.g., toggled directly from the Library list).

### 2. Reusable Provider-Agnostic OAuth Engine + Trakt Bidirectional Sync
- `lib/integrations/oauthEngine.js` handles PKCE (`S256`), MongoDB TTL `oauth_states`, AES-256-GCM token encryption at rest (`INTEGRATION_ENCRYPTION_KEY`), single-flight refresh mutex (`tokenVersion`), and HTTPS OAuth callback trampoline (`GET /oauth/callback/:provider` → `cour://oauth-callback/:provider` for providers like Trakt that disallow custom URL schemes).
- `lib/integrations/providers/traktProvider.js` handles:
  - Outbound push (`sync_outbox` with exponential backoff) via AKS `tmdbId + seasonNumber + episodeOffset`.
  - Inbound pull via `/sync/watched/shows?extended=progress&page=N&limit=250` (working around Trakt API Discussion #775 where unpaginated calls drop episodes), automatic fallback to `/sync/history/episodes?limit=1000`, `/sync/playback/episodes` partial playback progress, multi-season AKS `work` sibling expansion, and automatic `statusType=65` collection for watched/in-progress Trakt shows.

### 3. Mobile BFF Performance & Caching Architecture
- **Vercel Region Pinning**: `vercel.json` pins deployment to `regions: ["iad1"]` (same AWS `us-east-1` region as MongoDB Atlas).
- **MongoDB Compound Indexes**: `{ customerId: 1, refId: 1 }` and `{ customerId: 1, statusType: 1 }` on `anime_collection_status` (cutting detail DB reads to `4–8ms` and full collection reads to `29–56ms`).
- **In-Process Warm Caches**: 5-minute TTL cache in `lib/aks/aksClient.js` (subjects, works, batch items, people, characters) + 60s cache on search + 5-minute `IdentityLink` cache in `middleware/oidcAuth.js`.
- **Single-Hop Fast Search**: `GET /api/app/search` runs `getCustomerWatchCollection()` in parallel with a single AKS `POST /v1/search` call (`fallback: "local", fast: true, expandRelatedAnime: true`), eliminating `1 + 7` cross-region HTTP hops and blocking Bangumi live fallbacks.
- **Single-Hop Detail Path**: `GET /api/app/anime/:id` executes a single AKS `GET /v1/subjects/:id?include=episodes,characters,staff,workMembers&refresh=snapshot` call (served `< 5ms` from OCI local SQLite + `MirroredRegistryStore`) in parallel with a single-subject MongoDB query (`6–10ms`). Every `workMember` carries `externalRefs` (`bgm_id`), eliminating prior `hintedWorkId`, `batchSubjects([id])` fallback, and 400ms `series` timeout workarounds.
- **Cover URL Resolution & Schedule Metadata**: Resolves Bangumi CDN URLs directly from `externalRefs` and upgrades legacy `150px` `pic/cover/c/` paths via `normalizeBangumiCoverTier()` (`type=medium` `800px` for Schedule & Detail hero, `type=common` `400px` for list/library rows). `/api/app/schedule` requests `MOVIE`/`OVA` + `includeLongRunning: true` (`limit: 500`), derives `seasonGroup` from AKS `broadcast.debutSeason`, emits `isContinuing`, `isLongRunning`, `nextEpisodeAirDate`, and `nextEpisodeNumber`, and `/api/app/search/trending` caches dynamic seasonal trending queries for 6 hours.
