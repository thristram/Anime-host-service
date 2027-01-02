# Completed Backlog

Completed items moved out of [`backlog.md`](backlog.md).

---

## Strict Collection Filtering (`GET /api/collection`), Schedule Enrichment & Dynamic Trending Search *(Implemented & Verified)*
- Updated `CustomerCollectionManager.exportCustomerCollection()` and `GET /api/collection` to strictly filter `collected === true` (`statusType=65, status=1`) by default (matching `/api/app/library`), preventing soft-uncollected or orphan rows from reappearing in ADH; added `?includeUncollected=true` for diagnostics.
- Updated `syncDispatcher.pullFromProvider()` to respect explicit soft-uncollect tombstones (`existing.collected === false`) so Trakt sync never resurrects an explicitly removed anime while still auto-collecting newly watched Trakt shows.
- Upgraded `/api/app/schedule` to request `formats: ['TV', 'WEB', 'MOVIE', 'OVA']`, `originCountries: ['ALL']`, `includeLongRunning: true`, `limit: 500`, derive `seasonGroup` from AKS `broadcast.debutSeason`, upgrade cover images to `800px` `medium` tier (`normalizeBangumiCoverTier`), and emit `isContinuing`, `isLongRunning`, `nextEpisodeAirDate`, and `nextEpisodeNumber` on `AnimeCard`.
- Honored authoritative AKS `broadcast.airStatus` and `mainEpisodeCount` in `/api/app/library` and `/api/app/anime/:id` for accurate finished-air detection and progress totals.
- Added 6-hour cached `GET /api/app/search/trending` computing dynamic seasonal trending titles & studios from AKS.
- Exposed public `externalLinks` (`bangumi`, `tmdb`, `anilist`, `mal`, `anidb`, `official`; excluding `REJECTED` refs) on `GET /api/app/anime/:aksSubjectId`, plus admin-only `mikanani` (`蜜柑计划`) strictly when `req.auth.isAdmin === true`, verified with `scripts/app-bff.test.mjs`.

---

## Cour Mobile BFF, Watch Progress Isolation (`statusType=52`), Trakt Sync & Performance *(Implemented & Verified in Production)*
- Implemented isolated episode watch progress (`statusType=52`, including `status=2` partial playback progress) and strict collection contract (`statusType=65`, soft-uncollect, plus `scripts/backfill-collection-status.js`).
- Implemented unified `watchStatus` reconciliation (`deriveUnifiedWatchStatus`), per-episode `aired` calculation (`computeEpisodeAiredMap`), and automatic aired-episode backfill in `POST /api/app/progress/season` when marking a season Completed without `episodeIds`.
- Built provider-agnostic `OAuthClientEngine` (`lib/integrations/oauthEngine.js`), HTTPS callback trampoline (`GET /oauth/callback/:provider`), `sync_outbox` (`syncDispatcher.js`), and `TraktProvider` (with Discussion #775 pagination, `/sync/history/episodes` fallback, `/sync/playback/episodes` partial progress, AKS multi-season work resolution, and auto-collect).
- Built `/api/app/*` BFF (`schedule`, `library`, `anime/:id`, `search`, `progress/episode`, `progress/season`, admin-gated `progress/download`) and `lib/aks/aksClient.js` (OAuth2 `client_credentials` + caller bearer forwarding + 5m cache + 60s search cache).
- Switched `GET /api/app/search` to single-hop fast AKS Tantivy search (`fallback: "local", fast: true, expandRelatedAnime: true`) parallelized with MongoDB watch collection lookup.
- Simplified `GET /api/app/anime/:id` to a single AKS hop (`include=episodes,characters,staff,workMembers`, backed by AKS `MirroredRegistryStore` + `WorkMember.externalRefs`), deleting legacy `hintedWorkId`, `batchSubjects([id])` fallback, and 400ms `series` timeout workarounds.
- Added compound MongoDB indexes (`{ customerId: 1, refId: 1 }`, `{ customerId: 1, statusType: 1 }`), pinned Vercel deployment to `iad1`, added 5m `IdentityLink` cache, and emitted `Server-Timing` diagnostics.
- Verified with `18/18` tests in `npm test` (`scripts/app-bff.test.mjs`, `scripts/integrations.test.mjs`, etc.) and deployed live to `https://ahs.thenoirclub.com`. See [ADR 0004](adr/0004-cour-bff-watch-progress-and-trakt-sync.md).

---

## Vercel Serverless Compatibility & Zero-AKS Cleanup *(Implemented & Verified)*
- Deleted all unused legacy files and directories (`AKSHttpClient.js`, `AnimeManager.js`, `FileNameManagerBase.js`, `AnimeData.js`, `AnimeDownloadTask.js`, `AnimeEpisode.js`, `AnimeEpisodesManager.js`, `AnimeFile.js`, `enum.js`, `keywordHelper.js`, `uniqueIdHelper.js`, `models/Anime.js`, `migrate-to-aks*`, `shadow-*`, `GETTING_STARTED.md`, `certs/`, `uploads/`).
- Rewrote `lib/helpers/fileHelper.js` to pure string/FNV-1a hash utilities with zero `fs`/`path` imports.
- Refactored `lib/data_manager/TorrentManager.js` to match Mikanani RSS directly against MongoDB `anime_file_keywords` + `anime_preferences` (removing the last hidden `AKSHttpClient` dependency).
- Split Express app (`app.js`), Vercel entry (`api/index.js` + `vercel.json`), and standalone HTTP runner (`server.js`).
- Refactored `config/database.js` for `globalThis` Mongoose connection caching, modern driver options, and non-exiting error handling (`503 DB_UNAVAILABLE`).
- Removed dead `GET /api/collection/torrent/add` route and unused `AKS_BASE_URL`/`AKS_AUTH_TOKEN` env vars.
- Added `scripts/app.test.mjs` and wrote complete documentation (`README.md`, `docs/*`, `docs/adr/0001–0003`).

---

## BL-5 — Generic OIDC JWT Auth & `identity_links` *(Implemented & Verified)*
- Added `middleware/oidcAuth.js` (`jose` remote JWKS verification for `EdDSA`/`RS256`/`ES256`, discovery fallback, fail-closed production `503`, local dev bypass).
- Added `models/IdentityLink.js` mapping `(issuer, subject)` → stable `customerId` + `OIDC_BOOTSTRAP_LINKS` for zero-rewrite preservation of numeric `60000215`.
- Added `GET /api/me`, `Dockerfile`, `.dockerignore`, and `deploy/render.example.yaml`.
- Added `generateCustomerId()` (random provider-agnostic `usr_<24-hex>`), comma-separated multi-issuer `OIDC_ISSUER` support with per-issuer JWKS cache, and optional `OIDC_LINK_BY_VERIFIED_EMAIL` migration flag (default `false`).
- Added `scripts/migrate-customer-id.js` (with dry-run + JSON backup) and migrated legacy numeric `60000215` → persistent `usr_*` across all `4,428` `anime_collection_status` rows and `identity_links`.
- Verified via ephemeral multi-issuer Ed25519 Mock OIDC test suite (`scripts/oidc-auth.test.mjs`) and migration unit test (`scripts/migrate-customer-id.test.mjs`).

---

## Scheme B — `anime_preferences` Consolidation *(Implemented & Verified)*
- Added `models/AnimePreference.js` and `lib/data_manager/AnimePreferenceManager.js`.
- Migrated `anime_info` + legacy `statusType=66` subtitle rows into `anime_preferences` via `scripts/migrate-anime-preferences.js`.
- Removed all direct AKS proxy routes from `routes/anime.js` and `routes/collection.js`.
