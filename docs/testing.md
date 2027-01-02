# Testing

## Commands

```bash
npm test
```

Runs Node's built-in test runner (`node --test`) across all unit and integration suites.

## Test Inventory

| File | Tests | Verifies |
| --- | --- | --- |
| `scripts/app.test.mjs` | 5 | Vercel `api/index.js` exports Express handler; `createApp()` serves `/health`, `/`, `/api/me`, `404`; DB failure returns `503 DB_UNAVAILABLE` without crashing; `TorrentManager` parses Mikanani RSS, matches longest keyword, enriches preferences, builds magnet URIs with zero AKS dependency; `CustomerCollectionManager.exportCustomerCollection()` strictly filters `collected === true` by default (hiding soft-uncollected and orphan rows) |
| `scripts/oidc-auth.test.mjs` | 4 | Random `usr_*` generation, `parseIssuers` normalization, multi-issuer Ed25519 Mock OIDC JWKS verification, `OIDC_BOOTSTRAP_LINKS`, `OIDC_LINK_BY_VERIFIED_EMAIL` (and unverified spoof rejection), untrusted issuer `401`, expired token `401`, local dev bypass, and production fail-closed `503` |
| `scripts/migrate-customer-id.test.mjs` | 1 | Dry-run safety, backup export, and numeric + string `customerId` migration across `anime_collection_status` and `identity_links` |
| `scripts/migrate-anime-preferences.test.mjs` | 1 | Dry-run safety, `anime_info` + `statusType=66` merge into `anime_preferences`, and cleanup of legacy subtitle rows |
| `scripts/app-bff.test.mjs` | 6 | `statusType=52` isolation from `statusType=51`, `deriveUnifiedWatchStatus`, 30-day lookahead season resolver, full `/api/app/*` BFF (schedule with `MOVIE`/`OVA` + `isContinuing`/`isLongRunning` + `nextEpisodeAirDate` + `800px` `medium` covers + `debutSeason` `seasonGroup`, TBA filtering, library honoring AKS `airStatus`/`mainEpisodeCount`, detail + per-episode `aired`, admin-only download gating, single-hop fast search + person/character expansion, 6h cached `/api/app/search/trending`, episode ID resolution, season watched backfill), and `createAksClient` token caching |
| `scripts/integrations.test.mjs` | 3 | AES-256-GCM + PKCE S256 crypto helpers, provider-agnostic `OAuthClientEngine` (Trakt + dynamically registered 2nd provider, single-flight refresh, HTTPS callback trampoline), and `TraktProvider` + `SyncDispatcher` outbound offset mapping + inbound multi-season watched & partial playback pull into `statusType=52` + soft-uncollect tombstone preservation |

## Release Verification Checklist

- [ ] `npm test` passes (`20/20` tests green).
- [ ] Legacy ADH routes (`/api/anime`, `/api/collection`, `/api/downloads`) maintain zero AKS calls and zero regressions.
- [ ] `GET /health` returns HTTP `200` with `database: "connected"` after deploy.
- [ ] Unauthenticated `GET /api/me` returns HTTP `401` in production.
- [ ] Authenticated `GET /api/app/schedule`, `GET /api/app/library`, and `GET /api/app/search` respond cleanly with `Server-Timing`.
