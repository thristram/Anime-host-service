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
