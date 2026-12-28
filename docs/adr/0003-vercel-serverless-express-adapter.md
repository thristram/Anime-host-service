# ADR 0003: Express-on-Vercel Serverless Adapter & Mongoose Connection Caching

- **Status**: Accepted
- **Date**: 2026-12-28

## Context
After removing AKS runtime coupling and local filesystem scanning, AHS is a pure stateless HTTP + MongoDB CRUD service. Hosting it on Vercel Free eliminates server maintenance and provides automatic HTTPS, while local development and Docker deployments still need a standalone HTTP server.

## Decision
1. Extract Express app assembly into `app.js` exporting `createApp({ db, authMiddleware })` and a default singleton `app`, with zero `listen()` or `process.exit()` calls.
2. Add `api/index.js` re-exporting `app` and `vercel.json` rewriting `/(.*)` to `/api`.
3. Keep `server.js` as a thin standalone runner (`http.createServer(app)`) with `SIGTERM`/`SIGINT` graceful shutdown for local dev, Docker, and Render.
4. Cache Mongoose connection state on `globalThis.__ahsMongooseCache` in `config/database.js` to reuse pools across warm Serverless invocations, drop deprecated Mongoose options, and return HTTP `503 DB_UNAVAILABLE` from `/api` middleware when MongoDB is unreachable instead of exiting the process.

## Consequences
- **Positive**: Identical route and auth behavior across Vercel Serverless, Docker, Render, and local dev.
- **Positive**: Zero cold-crash loops when MongoDB Atlas experiences transient timeouts.
- **Trade-off**: MongoDB Atlas Network Access must allow Vercel's dynamic egress IPs (`0.0.0.0/0` protected by strong DB credentials and TLS).
