# Backlog

Active planned improvements for `AnimeHostService`. Completed items are moved to [`completed-backlog.md`](completed-backlog.md).

---

## AHS-BL-1 — Multi-User Scoping for `anime_preferences` and `anime_file_keywords`
- **Problem**: `anime_collection_status` is scoped by `customerId`, while `anime_preferences` and `anime_file_keywords` are currently global per `aksSubjectId`.
- **Plan**: Add optional `customerId` (defaulting to owner `60000215` via migration) with a compound unique index `(customerId, aksSubjectId)` so multiple OIDC users can store independent naming preferences and BT keyword offsets.

## AHS-BL-2 — OpenAPI Specification & Request Validation
- **Problem**: API contract is documented in Markdown (`docs/api-contract.md`), without runtime schema validation or generated OpenAPI JSON.
- **Plan**: Add lightweight Zod validation for request bodies and publish `/openapi.json` to simplify future iOS/macOS Swift client generation.

## AHS-BL-3 — Rate Limiting & RSS SSRF Guardrails
- **Problem**: `POST /api/downloads/torrent/mikanani` currently accepts arbitrary `rssUrl` strings from authenticated clients.
- **Plan**: Restrict `rssUrl` to allowlisted HTTPS hosts (e.g. `mikanani.me`, `mikanime.tv`) and add per-user rate limiting suitable for Serverless (or edge/WAF rules on Vercel).

## AHS-BL-4 — Client-Side Episode ID Enrichment Helper & Mobile Sync Ergonomics
- **Problem**: Native iOS/macOS clients want incremental sync (`?updatedSince=<iso>`) for `GET /api/collection` and `GET /api/anime/preferences`.
- **Plan**: Add `updatedAt` timestamps and optional `since` query filtering to reduce payload size on mobile networks.
