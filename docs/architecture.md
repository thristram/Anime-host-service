# Architecture & Technical Design

## System Boundaries

AHS strictly owns **mutable personal state** in MongoDB. It deliberately excludes public catalog metadata and local filesystem access:

| Concern | Owner |
| --- | --- |
| Public anime metadata, episodes, schedules, Bangumi/TMDB/Mikanani mappings | **AKS** (`https://aks.thenoirclub.com`) |
| Collections, watch/download status, naming preferences, BT filename keywords, OIDC identity links | **AHS** (MongoDB Atlas) |
| Local folder scanning, renaming, `ditto`/`mv` command generation | **Clients** (`AnimeReactDownloadHelper`, future iOS/macOS apps) |
| Authentication tokens & user login UI | **Generic OIDC Provider** (`thristram-auth` / future KitaCon OIDC) |

## Deployment Architecture (Vercel Serverless + Standalone)

```mermaid
flowchart TB
  subgraph Vercel["Vercel Serverless Function"]
    IDX["api/index.js"]
    APP["app.js (createApp)"]
    DB["config/database.js\n(globalThis Mongoose cache)"]
    AUTH["middleware/oidcAuth.js\n(jose JWKS + 5m IdentityLink cache)"]
    ROUTES["routes/\nanime.js | collection.js | downloads.js | app.js | integrations.js"]
    AKSCLI["lib/aks/aksClient.js\n(5m cache + 60s search cache)"]
    SYNC["lib/integrations/\noauthEngine | traktProvider | syncDispatcher"]
  end

  subgraph Docker["Optional Standalone / Docker / Render"]
    SRV["server.js\n(http.createServer + graceful shutdown)"]
  end

  MONGO[("MongoDB Atlas")]
  JWKS["OIDC Issuer /.well-known & JWKS"]
  MIKAN["Mikanani RSS XML"]

  IDX --> APP
  SRV --> APP
  APP --> DB
  APP --> AUTH
  APP --> ROUTES
  DB <--> MONGO
  AUTH -.-> JWKS
  ROUTES -.-> MIKAN
```

- **`app.js`**: Builds and exports the Express app (`createApp({ db, authMiddleware })` for tests, default export for runtimes). Never calls `listen()` or `process.exit()`.
- **`api/index.js` + `vercel.json`**: Rewrites `/(.*)` to `/api`, letting Vercel invoke the Express app directly as a Node.js Serverless Function.
- **`server.js`**: Standalone HTTP wrapper for local development (`npm run dev`), Docker, and Render with `SIGTERM`/`SIGINT` graceful shutdown.

## MongoDB Connection Pooling

In Serverless environments, cold starts execute module initialization once per container and reuse memory across warm requests. `config/database.js`:
1. Stores `{ conn, promise }` on `globalThis.__ahsMongooseCache`.
2. Returns immediately if `mongoose.connection.readyState === 1`.
3. Deduplicates concurrent in-flight `mongoose.connect()` calls via `globalCache.promise`.
4. Resets `globalCache.promise = null` and rethrows on failure (never exits the process).
5. Uses modern Mongoose 8 driver options (no deprecated `useNewUrlParser` / `useUnifiedTopology`).

An Express middleware mounted at `/api` calls `await db.connect()` before any route handler and translates connection failures into HTTP `503 { success: false, code: 'DB_UNAVAILABLE' }`.

## MongoDB Collections

### `anime_collection_status` (`models/Collection.js`)
Per-user status records keyed by `(contentType, contentId, refId, customerId, statusType)`:
- `contentType`: `2` (subject, `aks_subj_*`) or `7` (episode, `aks_ep_*`)
- `statusType`:
  - `65`: strict collected flag (`contentType=2`, `status=1` collected, `status=0` soft-uncollected)
  - `3`: interested / liked flag (`contentType=2`, `status=1|0`)
  - `50`: whole-season watch status (`contentType=2`: `0` 未看, `1` 已看完, `2` 追更中, `3` 养肥中/补番中, `-1` 已弃番)
  - `51`: **ADH-only** episode download status (`contentType=7`: `0` none, `1` preferred, `4` non-preferred) — skipped by Cour `getCustomerWatchCollection()`
  - `52`: **Cour-only** episode watch progress (`contentType=7`: `status=1` watched, `status=2` + `context={"progress": N}` half-watched, `status=0` unwatched)
- Compound indexes: `{ customerId: 1, refId: 1 }` and `{ customerId: 1, statusType: 1 }` (pinned to Vercel `iad1` alongside Atlas `aws-use1`).
- `customerId`: `Mixed` (preserves legacy numeric `60000215` alongside new string `usr_<24-hex>` IDs). `customerIdQuery()` matches `{ $in: [Number(id), id] }` for digit-only IDs.

### `external_integrations`, `oauth_states`, `sync_outbox` (`models/ExternalIntegration.js`, `models/OAuthState.js`, `models/SyncOutbox.js`)
- `external_integrations`: Unique `(customerId, provider)` storing AES-256-GCM encrypted `accessTokenEnc` / `refreshTokenEnc`, `expiresAt`, `tokenVersion`, `lastPullAt`, `lastPushAt`, `lastError`.
- `oauth_states`: Short-lived (10 min TTL) PKCE `codeVerifier` + CSRF `state` records consumed atomically during code exchange.
- `sync_outbox`: Durable outbound push retry queue with exponential backoff so third-party tracker errors never block local progress writes. See [ADR 0004](adr/0004-cour-bff-watch-progress-and-trakt-sync.md).

> Legacy `statusType=66` subtitle rows were migrated into `anime_preferences.preferredSubtitle` via `scripts/migrate-anime-preferences.js`.

### `anime_preferences` (`models/AnimePreference.js`)
Per-anime download & organization preferences keyed by unique `aksSubjectId`:
- `aksSubjectId` (string, unique, indexed)
- `preferredFileName` (string)
- `preferredFolderPath` (string)
- `nsfwFolder` (boolean)
- `preferredSubtitle` (string)

### `anime_file_keywords` (`models/AnimeFileKeywords.js`)
BT release filename matching rules:
- `keyword` (string)
- `animeId` (string, `aks_subj_*`)
- `offset` (number, BT filename episode → canonical episode offset; **kept private in AHS, never pushed to AKS**)
- `isPreferred` (boolean)

### `identity_links` (`models/IdentityLink.js`)
Maps external OIDC identities to stable internal `customerId`:
- Unique compound index: `(issuer, subject)`
- `customerId` (string, indexed)
- `email`, `name` (profile metadata updated on login)

## Auth Resolution Flow (`middleware/oidcAuth.js`)

1. **OIDC Mode** (when `OIDC_ISSUER` is configured; supports comma-separated issuers for zero-downtime provider migrations):
   - Extracts `Authorization: Bearer <token>` and reads the unverified `iss` claim to reject untrusted issuers immediately (no outbound discovery fetch).
   - Fetches/caches remote JWKS per issuer via `jose.createRemoteJWKSet` (discovery fallback from `<issuer>/.well-known/openid-configuration`; `OIDC_JWKS_URI` override applies only in single-issuer mode).
   - Verifies signature (`EdDSA`, `RS256`, `ES256`), `iss`, `exp`, and optional `aud` (`OIDC_AUDIENCE`).
   - Looks up or atomically upserts `(issuer, sub)` in `identity_links` in priority order:
     1. Existing `(issuer, subject)` row
     2. `OIDC_BOOTSTRAP_LINKS` match (`<issuer>|<sub>` or `<sub>`)
     3. Optional verified-email match (only when `OIDC_LINK_BY_VERIFIED_EMAIL=true` and `email_verified === true`)
     4. Provider-agnostic random ID via `generateCustomerId()` (`usr_<24-hex>`)
2. **Fail-Closed Production Mode**: If `NODE_ENV=production` and `OIDC_ISSUER` is empty, responds `503 AUTH_NOT_CONFIGURED`.
3. **Local Dev Bypass**: In non-production with no `OIDC_ISSUER`, uses `Customer-Id` header or `DEV_BYPASS_CUSTOMER_ID`.

## Mikanani RSS Matching (`lib/data_manager/TorrentManager.js`)

1. Downloads RSS XML via `MikananiHttpClient` (15 s timeout).
2. Parses `<item>` entries + custom `<torrent>` namespace using `rss-parser`.
3. Loads `anime_file_keywords` sorted longest-first and matches via substring inclusion.
4. Enriches matched entries from `anime_preferences` (`preferredFileName`, `preferredFolderPath`), extracts `episodeNumber` via `fileHelper.getEpisodeNumberFromFileName()`, applies keyword `offset`, builds deterministic `k_<fnv1a64>` IDs, and converts `.torrent` URLs to `magnet:?xt=urn:btih:...` links.
5. Sets `episodeId: null`; clients resolve AKS episode IDs themselves from AKS.
