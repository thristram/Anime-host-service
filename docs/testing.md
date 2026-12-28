# Testing

## Commands

```bash
npm test
```

Runs Node's built-in test runner (`node --test`) across all unit and integration suites.

## Test Inventory

| File | Tests | Verifies |
| --- | --- | --- |
| `scripts/app.test.mjs` | 4 | Vercel `api/index.js` exports Express handler; `createApp()` serves `/health`, `/`, `/api/me`, `404`; DB failure returns `503 DB_UNAVAILABLE` without crashing; `TorrentManager` parses Mikanani RSS, matches longest keyword, enriches preferences, builds magnet URIs with zero AKS dependency |
| `scripts/oidc-auth.test.mjs` | 4 | Random `usr_*` generation, `parseIssuers` normalization, multi-issuer Ed25519 Mock OIDC JWKS verification, `OIDC_BOOTSTRAP_LINKS`, `OIDC_LINK_BY_VERIFIED_EMAIL` (and unverified spoof rejection), untrusted issuer `401`, expired token `401`, local dev bypass, and production fail-closed `503` |
| `scripts/migrate-customer-id.test.mjs` | 1 | Dry-run safety, backup export, and numeric + string `customerId` migration across `anime_collection_status` and `identity_links` |
| `scripts/migrate-anime-preferences.test.mjs` | 1 | Dry-run safety, `anime_info` + `statusType=66` merge into `anime_preferences`, and cleanup of legacy subtitle rows |

## Release Verification Checklist

- [ ] `npm test` passes (7/7 tests green).
- [ ] No runtime references to `AKSHttpClient`, `AKS_BASE_URL`, `AKS_AUTH_TOKEN`, `AnimeManager`, or `FileNameManagerBase`.
- [ ] `GET /health` returns HTTP `200` with `database: "connected"` after deploy.
- [ ] Unauthenticated `GET /api/me` returns HTTP `401` in production.
- [ ] Authenticated `GET /api/collection` returns existing `60000215` items when `OIDC_BOOTSTRAP_LINKS` is configured.
