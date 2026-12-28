# Setup & Deployment Guide

## 1. Local Development

```bash
npm install
cp .env.example .env
# Edit .env: set MONGODB_URI (and optionally OIDC_ISSUER / OIDC_BOOTSTRAP_LINKS)
npm run dev
```

Verify locally:
```bash
curl -fsS http://localhost:3008/health
```

### Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `MONGODB_URI` | **Yes** | MongoDB connection string (MongoDB Atlas recommended for cloud). |
| `OIDC_ISSUER` | **Prod: Yes** | Standard OIDC issuer URL (comma-separated for zero-downtime IdP migrations). |
| `OIDC_JWKS_URI` | No | Explicit JWKS endpoint (single-issuer mode only; defaults to discovery). |
| `OIDC_AUDIENCE` | No | Expected JWT `aud` claim (leave blank if clients forward signed `id_token`). |
| `OIDC_BOOTSTRAP_LINKS` | No | Comma-separated `[issuer|]sub=customerId` bindings for first login (e.g. `<your-sub>=usr_...`). |
| `OIDC_LINK_BY_VERIFIED_EMAIL` | No | Set to `true` temporarily during IdP migration to link matching `email_verified: true` logins (default `false`). |
| `CORS_ORIGIN` | No | `*`, single origin, or comma-separated allowed origins (default `*`). |
| `MIKANANI_RSS_URL` | No | Default RSS feed URL when `POST /api/downloads/torrent/mikanani` omits `rssUrl`. |
| `PORT` | No | Standalone HTTP port (default `3008`; ignored on Vercel). |
| `DEV_BYPASS_CUSTOMER_ID` | No | Local non-production fallback `customerId` when `OIDC_ISSUER` is empty. |

> AHS does **not** use `AKS_BASE_URL` or `AKS_AUTH_TOKEN`.

---

## 2. Deploy to Vercel Serverless (Recommended)

### Prerequisites
- MongoDB Atlas cluster (Free M0 is sufficient) with existing data migrated or fresh.
- **Atlas Network Access**: add `0.0.0.0/0` (Vercel Serverless uses dynamic egress IPs; enforce strong DB user credentials).

### Deploy Steps
1. Push this repository to GitHub.
2. In Vercel Dashboard → **Add New → Project**, import `AnimeHostService`.
   - Framework Preset: **Other** (zero build step required; `vercel.json` routes `/(.*)` → `/api` backed by `api/index.js`).
   - Node.js Version: **20.x** or **22.x**.
3. Configure Environment Variables (Production):
   - `MONGODB_URI`
   - `OIDC_ISSUER` (exact issuer from `/.well-known/openid-configuration`)
   - `OIDC_BOOTSTRAP_LINKS` (e.g. `<your-sub>=60000215`)
   - Optional: `OIDC_AUDIENCE`, `CORS_ORIGIN`, `MIKANANI_RSS_URL`
4. Click **Deploy**.
5. *(Optional)* Add custom domain (e.g. `ahs.thenoirclub.com`) under **Settings → Domains** and point a DNS `CNAME` to Vercel's target.
6. Verify deployment:
   ```bash
   curl -fsS https://<your-ahs-domain>/health
   # Expected: {"success":true,...,"database":"connected"}

   curl -i https://<your-ahs-domain>/api/me
   # Expected: HTTP 401 {"success":false,"code":"AUTH_REQUIRED",...}
   ```
7. Point clients (e.g. `AnimeReactDownloadHelper` `AHS_API_BASE_URL`) to `https://<your-ahs-domain>`.

---

## 3. Deploy with Docker

```bash
docker build -t anime-host-service .
docker run -d --name ahs -p 3008:3008 --env-file .env --restart unless-stopped anime-host-service
curl -fsS http://127.0.0.1:3008/health
```

---

## 4. Deploy to Render

See [`deploy/render.example.yaml`](../deploy/render.example.yaml). Set `MONGODB_URI`, `OIDC_ISSUER`, and `OIDC_BOOTSTRAP_LINKS` as secret env vars in Render Dashboard.
