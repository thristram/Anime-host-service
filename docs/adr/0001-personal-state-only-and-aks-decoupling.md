# ADR 0001: Personal-State-Only Boundary & Zero Runtime AKS Coupling

- **Status**: Accepted
- **Date**: 2026-12-28

## Context
AHS previously combined three unrelated responsibilities: public anime catalog proxying (Bangumi/TMDB/AKS), local macOS filesystem scanning (`fs`, `ditto`, `mv`), and personal MongoDB collection tracking. Keeping catalog proxying inside AHS duplicated work with the standalone Rust **Anime Knowledge Service (AKS)**, and local filesystem access prevented cloud deployment.

## Decision
1. AHS owns **personal mutable state only**: `anime_collection_status`, `anime_preferences`, `anime_file_keywords`, `identity_links`, and pure-HTTP Mikanani RSS XML parsing.
2. Public anime metadata, episode lists, broadcast schedules, and cross-platform external ID mappings (`bangumi`, `tmdb`, `mal`, `anilist`, `anidb`, `mikanani`) live exclusively in AKS.
3. Local filesystem scanning and rename command execution live exclusively in client apps (e.g., `AnimeReactDownloadHelper` local Node route, future macOS/iOS apps).
4. AHS holds **zero runtime dependency on AKS** — not even inside `TorrentManager` RSS parsing. It stores opaque `aksSubjectId` / `aks_ep_*` strings as foreign keys only.

## Consequences
- **Positive**: AHS can run on any stateless serverless platform (Vercel) with zero disk and stays available even during AKS maintenance or snapshot updates.
- **Positive**: BT release keyword offsets stay private in AHS and never pollute AKS's canonical knowledge graph.
- **Trade-off**: Clients (e.g. DownloadHelper's BFF) join AHS personal state with AKS public metadata and resolve AKS `episodeId` values client/BFF-side.
