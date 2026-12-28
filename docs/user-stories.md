# User Stories

## Personas

- **Owner / Collector (`60000215`)**: Uses `AnimeReactDownloadHelper` (and later iOS/macOS clients) to track anime progress, organize local files, and parse Mikanani RSS feeds without losing historical collection data.
- **Additional Authenticated User**: Signs in via the configured OIDC provider (`thristram-auth` or a future KitaCon OIDC provider) and gets an isolated personal collection automatically.
- **Client Developer / Operator**: Deploys AHS on Vercel Serverless (or Docker/Render) with zero local disk requirements and connects it to MongoDB Atlas + OIDC.

---

## Stories

### US-1 — Track Personal Collection & Episode Progress
> As a collector, I want to add/remove anime (`aks_subj_*`) in my collection and update watch/download status for subjects and episodes (`aks_ep_*`), so that my progress stays synced across Web, iOS, and macOS clients.

**Acceptance Criteria**
- `GET /api/collection` returns only the authenticated caller's collection items, keyed by canonical AKS subject ID.
- `POST /api/collection/status` and `POST /api/collection/status/bulk` upsert subject/episode statuses idempotently.
- `DELETE /api/collection/anime` removes only records matching the caller's `customerId` and the requested `refId`.

### US-2 — Manage Per-Anime Naming Preferences & Filename Keywords
> As a collector, I want to store preferred filename prefixes, folder paths, NSFW folder flags, preferred subtitle groups, and BT filename matching keywords (with per-keyword episode offsets), so that my local client can rename and sort downloaded episodes cleanly.

**Acceptance Criteria**
- Preferences live in `anime_preferences` keyed by `aksSubjectId` (never duplicating public metadata or `statusType=66` rows).
- Keywords live in `anime_file_keywords` and are returned longest-first by `GET /api/anime/keywords` to prevent short-title false matches.
- Client-side edits to `tmdbId` / `mikananiId` / `seasonNumber` / `episodeOffset` go directly to AKS, never to AHS.

### US-3 — Parse Mikanani RSS Feeds Without AKS or Local Disk
> As a collector, I want to submit a Mikanani RSS URL and receive torrent entries matched against my saved keywords with magnet links, episode numbers, offsets, and naming preferences, so that I can select releases to download even when AHS runs in the cloud.

**Acceptance Criteria**
- `POST /api/downloads/torrent/mikanani` fetches and parses the RSS XML purely over HTTP.
- Matching uses MongoDB `anime_file_keywords` (longest keyword first) and `anime_preferences` without calling AKS or touching local disk.
- Responses include `magnet:?` URIs, parsed `episodeNumber`, `offset`, `preferredFileName`, `preferredFolderPath`, `isPreferred`, and `tasks`.

### US-4 — Sign In With Any Standard OIDC Provider & Preserve Legacy History
> As an existing collector migrating to cloud OIDC, I want my first OIDC login to map directly to my existing numeric `customerId` (`60000215`), so that none of my 4,000+ historical collection rows need to be rewritten.

**Acceptance Criteria**
- `OIDC_BOOTSTRAP_LINKS=<sub>=60000215` (or `<issuer>|<sub>=60000215`) binds first login in `identity_links`.
- Subsequent logins reuse the stored `customerId` regardless of token rotation.
- Brand-new users without a bootstrap mapping receive a deterministic `usr_<24-hex>` `customerId`.
- Production refuses unauthenticated requests if `OIDC_ISSUER` is missing (`503 AUTH_NOT_CONFIGURED`).

### US-5 — Deploy Cleanly to Vercel Serverless
> As an operator, I want to deploy AHS directly to Vercel Serverless backed by MongoDB Atlas, so that I pay `$0/mo` with automatic HTTPS and zero server maintenance.

**Acceptance Criteria**
- Express `app` is exported from `app.js` and re-exported by `api/index.js` with `vercel.json` rewriting all paths to `/api`.
- No code calls `app.listen()` or `process.exit()` when imported as a Serverless function.
- Mongoose connections are cached on `globalThis` across warm invocations and return `503 DB_UNAVAILABLE` if MongoDB is unreachable.

### US-6 — Stay Completely Decoupled From AKS at Runtime
> As an architect, I want AHS to have zero runtime calls to AKS, so that an AKS maintenance window or snapshot swap never breaks personal collection reads/writes.

**Acceptance Criteria**
- Zero imports of `AKSHttpClient`, `AKS_BASE_URL`, or `AKS_AUTH_TOKEN` remain in runtime code.
- Clients join AHS personal data with AKS public catalog data in their own BFF or app layer.
