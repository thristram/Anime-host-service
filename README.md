# Anime Host Service (AHS)

A lightweight, **Vercel Serverless-ready** (`iad1`) Express API that owns **personal anime state, mobile BFF aggregation, and multi-provider external tracker sync**: user collections, isolated watch (`statusType=52`) and download (`statusType=51`) progress, per-anime download/naming preferences, filename matching keywords, OIDC identity links, AES-256-GCM encrypted OAuth integrations (Trakt + extensible registry), and pure-HTTP Mikanani RSS feed parsing.

Public anime metadata (titles, cover images, episodes, broadcast schedules, Tantivy full-text/Pinyin search, and cross-platform external IDs such as Bangumi, TMDB, MAL, AniList, and Mikanani) lives exclusively in the standalone **[Anime Knowledge Service (AKS)](https://github.com/thristram/anime-knowledge-service)**. Legacy ADH routes (`/api/anime`, `/api/collection`, `/api/downloads`) remain decoupled from AKS, while the Cour mobile BFF (`/api/app/*`) and sync engine (`/api/integrations/*`) read AKS via `lib/aks/aksClient.js`.

## Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients (Web / iOS / macOS)"]
    ADH["AnimeReactDownloadHelper\n(Next.js BFF + Local File Scan)"]
    MOBILE["Future iOS / macOS Apps"]
  end

  subgraph Identity["Identity Provider"]
    OIDC["Generic OIDC / JWKS\n(e.g. thristram-auth)"]
  end

  subgraph Cloud["Cloud APIs"]
    AHS["Anime Host Service (AHS)\nVercel Serverless / Docker"]
    AKS["Anime Knowledge Service (AKS)\nRust + R2 SQLite + Neon Postgres"]
  end

  MONGO[("MongoDB Atlas\nanime_collection_status\nanime_preferences\nanime_file_keywords\nidentity_links")]
  MIKAN["Mikanani RSS XML"]

  ADH -->|"Bearer JWT"| AHS
  ADH -->|"Bearer JWT"| AKS
  MOBILE -->|"Bearer JWT"| AHS
  MOBILE -->|"Bearer JWT"| AKS
  OIDC -.->|"JWKS Discovery"| AHS
  OIDC -.->|"JWKS Discovery"| AKS
  AHS <--> MONGO
  AHS -.->|"HTTP GET XML"| MIKAN
```

## Quickstart

### Local Development

```bash
npm install
cp .env.example .env
# Fill in MONGODB_URI (and optional OIDC_ISSUER / OIDC_BOOTSTRAP_LINKS)
npm run dev
```

When `OIDC_ISSUER` is empty in `development`, AHS accepts `Customer-Id` headers or falls back to `DEV_BYPASS_CUSTOMER_ID` (default `60000215`). In `production`, `OIDC_ISSUER` is mandatory (returns `503 AUTH_NOT_CONFIGURED` otherwise).

### Deploy to Vercel

1. Import this repository into Vercel (auto-detects `vercel.json` + `api/index.js`).
2. Add environment variables: `MONGODB_URI`, `OIDC_ISSUER`, `OIDC_BOOTSTRAP_LINKS` (optional `OIDC_AUDIENCE`, `CORS_ORIGIN`, `MIKANANI_RSS_URL`).
3. Allow Vercel egress in MongoDB Atlas Network Access (`0.0.0.0/0` with strong credentials).
4. Verify `GET https://<your-domain>/health`.

Full walkthrough: [Setup & Deployment Guide](docs/setup-and-deployment.md).

### Docker / Standalone

```bash
docker build -t anime-host-service .
docker run --rm -p 3008:3008 --env-file .env anime-host-service
```

## Active API Surface

| Area | Endpoints | Auth |
| --- | --- | --- |
| Service | `GET /`, `GET /health` | Public |
| Identity | `GET /api/me` | OIDC / Dev Bypass |
| Preferences & Keywords | `GET /api/anime/keywords`, `GET /api/anime/preferences`, `POST /api/anime/preferences/bulk`, `GET /api/anime/:id/preferences`, `PUT /api/anime/:id/preferences`, `POST /api/anime/:id/update` *(alias)*, `GET /api/anime/:id/searchkeywords` | OIDC / Dev Bypass |
| Collection & Progress | `GET /api/collection`, `POST /api/collection/anime/add`, `POST /api/collection/anime/localized/add` *(alias)*, `POST /api/collection/anime/uncollect`, `DELETE /api/collection/anime`, `POST /api/collection/status`, `POST /api/collection/status/bulk` | OIDC / Dev Bypass |
| Mikanani RSS | `POST /api/downloads/torrent/mikanani` | OIDC / Dev Bypass |
| Cour Mobile BFF | `GET /api/app/schedule`, `GET /api/app/library`, `GET /api/app/anime/:id`, `GET /api/app/search`, `POST /api/app/progress/episode`, `POST /api/app/progress/season`, `POST /api/app/progress/download` *(admin)* | OIDC / Dev Bypass |
| External OAuth & Sync | `GET /api/integrations/providers`, `POST /api/integrations/:provider/authorize`, `POST /api/integrations/:provider/exchange`, `POST /api/integrations/sync`, `POST /api/integrations/:provider/sync`, `DELETE /api/integrations/:provider`, `GET /oauth/callback/:provider` *(public trampoline)* | OIDC / Public Callback |

## Documentation

| Document | Purpose |
| --- | --- |
| [User Stories](docs/user-stories.md) | Personas and user flows across Web, iOS, and macOS clients |
| [Requirements](docs/requirements.md) | Functional (`FR-1`–`FR-6`) and non-functional (`NFR-1`–`NFR-5`) requirements |
| [Architecture & Tech Design](docs/architecture.md) | Boundaries, MongoDB schemas, Vercel Serverless lifecycle, OIDC & RSS matching |
| [API Contract](docs/api-contract.md) | Request/response DTOs, status codes, and error contract for every endpoint |
| [Setup & Deployment](docs/setup-and-deployment.md) | Local dev, MongoDB Atlas, Vercel, Docker, and Render setup guide |
| [Testing](docs/testing.md) | Test suite inventory, commands, and release checklist |
| [Backlog](docs/backlog.md) | Active planned improvements |
| [Completed Backlog](docs/completed-backlog.md) | Completed milestones (Scheme B, BL-5, Vercel & zero-AKS cleanup) |
| [ADR 0001](docs/adr/0001-personal-state-only-and-aks-decoupling.md) | Personal-state-only boundary & zero runtime AKS dependency |
| [ADR 0002](docs/adr/0002-generic-oidc-and-identity-links.md) | Generic OIDC JWT verification & `identity_links` mapping |
| [ADR 0003](docs/adr/0003-vercel-serverless-express-adapter.md) | Express-on-Vercel Serverless adapter & Mongoose pooling |
| [ADR 0004](docs/adr/0004-cour-bff-watch-progress-and-trakt-sync.md) | Cour BFF, `statusType=52` isolation, reusable OAuth/Trakt sync & latency engineering |
