# Completed Backlog

Completed items moved out of [`backlog.md`](backlog.md).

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
