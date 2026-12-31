# API Contract

All `/api/*` endpoints require either:
- `Authorization: Bearer <oidc-jwt>` (when `OIDC_ISSUER` is set — mandatory in production), or
- `Customer-Id: <id>` / `DEV_BYPASS_CUSTOMER_ID` (non-production local dev only).

If MongoDB is unreachable on any `/api/*` route, AHS returns:
```json
{ "success": false, "code": "DB_UNAVAILABLE", "message": "Database connection unavailable", "error": "..." }
```
with HTTP **`503`**.

---

## Service & Identity

### `GET /health` *(Public)*
Returns HTTP `200`:
```json
{
  "success": true,
  "message": "Server is healthy",
  "timestamp": "2026-12-28T10:00:00.000Z",
  "uptime": 12.34,
  "environment": "production",
  "database": "connected"
}
```

### `GET /` *(Public)*
Returns service name, version, and active endpoint prefixes.

### `GET /api/me`
Returns the resolved caller identity from `oidcAuth`:
```json
{
  "success": true,
  "data": {
    "mode": "oidc",
    "issuer": "https://auth.thenoirclub.com/api/auth",
    "subject": "6a82d55070a8c5fad7cb1740",
    "customerId": "60000215",
    "email": "user@example.com",
    "name": "User"
  }
}
```

---

## Anime Preferences & Keywords (`/api/anime`)

### `GET /api/anime/keywords`
Returns all `anime_file_keywords` documents sorted **longest keyword first**.
```json
{
  "success": true,
  "message": "Success",
  "count": 2,
  "data": [
    { "keyword": "Frieren S2", "animeId": "aks_subj_...", "offset": 28, "isPreferred": true }
  ]
}
```

### `GET /api/anime/preferences?ids=id1,id2`
Lists preferences. Omit `ids` to return all preference documents.

### `POST /api/anime/preferences/bulk`
Body: `{ "ids": ["aks_subj_1", "aks_subj_2"] }`
Returns `{ success, message, count, data: Preference[] }`.

### `GET /api/anime/:id/preferences`
Returns a single preference document (or default empty fields if none saved yet).

### `PUT /api/anime/:id/preferences` *(alias: `POST /api/anime/:id/update`)*
Upserts preference fields and optionally replaces `anime_file_keywords` when `searchKeywords` is provided as an array.
```json
{
  "preferredFileName": "Frieren S02E",
  "preferredFolderPath": "/Frieren/S2",
  "nsfwFolder": false,
  "preferredSubtitle": "LoliHouse",
  "searchKeywords": [
    { "keyword": "Frieren S2", "offset": 0, "isPreferred": true }
  ]
}
```
Response: `{ success: true, message: "Success", data: Preference, keywords: Keyword[] }`.

### `GET /api/anime/:id/searchkeywords`
Returns all keywords for one `aksSubjectId`.

---

## Collection & Progress (`/api/collection`)

### `GET /api/collection`
Returns aggregated collection items for the caller's `customerId`:
```json
{
  "success": true,
  "message": "Success",
  "data": [
    {
      "contentId": "aks_subj_...",
      "collected": true,
      "interested": true,
      "watchStatus": 2,
      "ep": {
        "aks_ep_...": { "status": 1 }
      },
      "lastUpdate": "2026-12-28T00:00:00.000Z"
    }
  ]
}
```

### `POST /api/collection/anime/add` *(alias: `POST /api/collection/anime/localized/add`)*
Ensures an `anime_preferences` row exists and records `statusType=65` (collected) for the caller.
```json
{ "aksSubjectId": "aks_subj_...", "preferredSubtitle": "LoliHouse" }
```
Response (`201`): `{ success: true, message: "Collection updated successfully", data: { aksSubjectId, preference } }`.

### `DELETE /api/collection/anime`
Body: `{ "animeId": "aks_subj_..." }`
Deletes all collection records matching caller's `customerId` and `refId = animeId`.

### `POST /api/collection/status`
Upserts a single status row (`contentType`, `contentId`, `refId`, `statusType`, `status`, optional `context`).

### `POST /api/collection/status/bulk`
Body: non-empty array of status rows (same schema as `/status`). Upserts via MongoDB `bulkWrite`.

---

## Mikanani RSS (`/api/downloads`)

### `POST /api/downloads/torrent/mikanani`
Body: `{ "rssUrl": "https://mikanani.me/RSS/MyBangumi?token=..." }` (falls back to `MIKANANI_RSS_URL` if omitted).

Response:
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "files": [
      {
        "id": "k_...",
        "name": "[LoliHouse] Frieren S2 - 05 [WebRip 1080p].mkv",
        "displayName": "Frieren S02E 33",
        "fullPath": "magnet:?xt=urn:btih:...",
        "extension": ".mkv",
        "size": 1048576,
        "modifiedAt": "2026-07-01T12:00:00.000Z",
        "episodeNumber": 5,
        "offset": 28,
        "animeId": "aks_subj_...",
        "isPreferred": true,
        "preferredFileName": "Frieren S02E33.mkv",
        "preferredFolderPath": "/Frieren/S2",
        "episodeId": null,
        "tasks": [
          {
            "id": "k_...-downloadtorrent-torrent",
            "type": "torrent",
            "initialized": true,
            "pathExist": true,
            "sourcePath": "magnet:?xt=urn:btih:...",
            "destinationPath": "",
            "command": "magnet:?xt=urn:btih:..."
          }
        ],
        "commands": ["magnet:?xt=urn:btih:..."]
      }
    ]
  }
}
```


---

## Cour App BFF (`/api/app`)

### `GET /api/app/schedule?year=&season=&sortBy=rank|score|airDate`
Returns seasonal schedule grouped by weekday (`1=Mon..7=Sun`) merged with the caller's collection & episode watch state.
- `year` range: `2010` .. `currentYear + 1`; `season`: `winter | spring | summer | fall`.
- If omitted, applies the **30-day lookahead default** (switches to the next season when `≤ 30` days remain in the current season).
- Filters out year-only TBA placeholder entries (`YYYY-01-01` with 0 episodes and no broadcast time) from Winter schedules, exposes `originCountry` (`JP|CN|KR|US|UNKNOWN`) on every card, and emits `Server-Timing`.

### `GET /api/app/library`
Returns all collected anime (`statusType=65, status=1`) hydrated with AKS metadata, unified `watchStatus` (`deriveUnifiedWatchStatus`), summary counts (`total`, `watched`, `following`, `waiting`, `withdrawn`, `interested`), and `lastUpdate` / `lastWatchedAt`. Skips ADH `statusType=51` rows via `getCustomerWatchCollection()`.

### `GET /api/app/anime/:aksSubjectId`
Returns rich anime detail (synopsis, tags, characters + CV, staff, related anime series with covers, main episodes with per-episode `aired: bool`, `watched: bool`, and `progress: 0..100` from `statusType=52`) in a single AKS hop (`include=episodes,characters,staff,workMembers&refresh=snapshot`) parallelized with single-subject MongoDB lookup.
- For admin callers (`req.auth.isAdmin === true`), also includes `canViewDownloadProgress: true` and per-episode `downloadStatus` (`statusType=51`).

### `GET /api/app/search?q=&scope=all|anime|character|person&year=&season=`
Runs `getCustomerWatchCollection()` in parallel with a single fast AKS `POST /v1/search` (`fallback: "local", fast: true, expandRelatedAnime: true`, 60s in-memory cache). Returns deduplicated `ANIME` cards with `matchType` and localized `matchLabel` (e.g., `动画制作 · MAPPA`, `声优 · 种崎敦美（芙莉莲）`, `角色 · 芙莉莲（CV: 种崎敦美）`), or browses by `year` + `season` when `q` is empty.

### `POST /api/app/progress/episode`
Body: `{ "aksSubjectId": "...", "aksEpisodeId": "...", "episodeNumber": 1, "watched": true }`
Resolves real AKS episode ID from `episodeNumber` when needed, writes `contentType=7, statusType=52, context=''` (isolated from ADH download `statusType=51`), ensures collection (`statusType=65, status=1`), and fans out to connected external providers via `sync_outbox`.

### `POST /api/app/progress/season`
Body: `{ "aksSubjectId": "...", "watchStatus": 1, "markAllAiredWatched": false, "episodeIds": [] }`
Writes `statusType=50` (`-1|0|1|2|3`), ensures collection, and fans out to connected external providers. When `watchStatus === 1` (`已看完`) and `episodeIds` is empty, automatically fetches the anime's main episodes from AKS and marks all aired episodes watched (`statusType=52, status=1, context=''`).

### `POST /api/app/progress/download` *(Admin only)*
Body: `{ "aksSubjectId": "...", "aksEpisodeId": "...", "status": 1 }` (`0|1|4`)
Updates ADH download state (`statusType=51`). Returns `403 ADMIN_REQUIRED` for non-admin callers.

---

## External OAuth & Sync (`/api/integrations` + `/oauth/callback/:provider`)

### `GET /api/integrations/providers`
Returns the dynamic list of registered OAuth providers (`id`, `displayName`, `configured`, `connected`, `status`, `username`, `capabilities`, `lastPullAt`, `lastPushAt`, `lastError`).

### `POST /api/integrations/:provider/authorize`
Body: `{ "redirectUri": "https://ahs.thenoirclub.com/oauth/callback/trakt" }`
Returns `{ authorizeUrl, state }` with short-lived MongoDB TTL state (and PKCE `S256` when enabled by the provider).

### `GET /oauth/callback/:provider` *(Public HTTPS Trampoline)*
Redirects provider callbacks (`?code=&state=&error=`) to the native iOS app scheme (`cour://oauth-callback/:provider?...`) for OAuth providers (such as Trakt) that require HTTPS redirect URIs.

### `POST /api/integrations/:provider/exchange`
Body: `{ "code": "...", "state": "..." }`
Validates state, exchanges authorization code, stores AES-256-GCM encrypted tokens, and triggers an initial pull.

### `POST /api/integrations/sync` / `POST /api/integrations/:provider/sync`
Pulls watched history (paginated `/sync/watched/shows?extended=progress` + `/sync/history/episodes` fallback) and half-watched playback progress (`/sync/playback/episodes`) into `statusType=52`, auto-collects matched shows (`statusType=65`), reconciles `statusType=50`, and flushes pending `sync_outbox` retries.

### `DELETE /api/integrations/:provider`
Revokes the token (best-effort) and removes the stored integration.
