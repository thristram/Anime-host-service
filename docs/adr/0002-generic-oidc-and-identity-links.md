# ADR 0002: Generic OIDC JWT Verification & `identity_links` Mapping

- **Status**: Accepted
- **Date**: 2026-12-28

## Context
Existing collection history (`4,400+` rows) is keyed by numeric `customerId: 60000215`. AHS is moving to the cloud and must support authentication from `thristram-auth` today and a dedicated KitaCon OIDC provider in the future, without locking into one vendor SDK or rewriting historical MongoDB documents.

## Decision
1. Verify `Authorization: Bearer <jwt>` using standard OIDC discovery + remote JWKS via `jose` (`EdDSA`, `RS256`, `ES256`), validating `iss`, `exp`, `sub`, and optional `aud` (`OIDC_AUDIENCE`).
2. Persist `(issuer, subject) -> customerId` mappings in a dedicated `identity_links` collection.
3. Support `OIDC_BOOTSTRAP_LINKS=[issuer|]sub=customerId` for explicit bindings, optional `OIDC_LINK_BY_VERIFIED_EMAIL=true` during controlled IdP migration windows (default `false`), and generate random provider-agnostic `usr_<24-hex>` IDs via `generateCustomerId()` for new users.
4. Support comma-separated multi-issuer `OIDC_ISSUER` values with per-issuer JWKS caching so old and new providers can run side-by-side during zero-downtime migrations.
5. Keep `Collection.customerId` as `Mixed` and query numeric IDs with `{ $in: [Number(id), id] }` for backwards compatibility while providing `scripts/migrate-customer-id.js` to migrate legacy numeric IDs to persistent `usr_*` strings.
6. Fail closed in production (`503 AUTH_NOT_CONFIGURED`) if `OIDC_ISSUER` is omitted.

## Consequences
- **Positive**: Swapping identity providers only changes environment variables and adds rows to `identity_links`; zero collection data migration required.
- **Positive**: AHS needs no OIDC client secret — it is a pure Resource Server.
- **Trade-off**: `OIDC_AUDIENCE` is left optional while Better Auth clients fall back to forwarding signed `id_token`s; strict audience enforcement can be enabled once JWT access tokens with resource audiences are rolled out.
