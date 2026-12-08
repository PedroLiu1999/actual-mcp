# Configuration Reference

`actual-mcp` validates all environment variables at startup using Zod (`src/config.ts`). Invalid or missing required variables fail fast with a descriptive `Invalid startup configuration` error.

---

## Complete Environment Variable Table

| Variable | Required | Default | Description & Example |
| :--- | :---: | :--- | :--- |
| `PUBLIC_URL` | **Yes** (Docker)<br>Auto (Vercel) | — | Public HTTPS origin without a trailing slash (e.g. `https://actual-mcp.example.com`). Your MCP endpoint is `${PUBLIC_URL}/mcp`. Auto-derived on Vercel from `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` unless overridden for a custom domain. |
| `LOGO_URL` | No | `${PUBLIC_URL}/logo.png` | Custom URL for OAuth server and protected resource `logo_uri` metadata. |
| `PORT` | No | `3000` | Port (`1–65535`) the HTTP server listens on inside the container. `docker-compose.yml` binds `127.0.0.1:${PORT:-3000}:3000`. |
| `ACTUAL_MCP_VERSION` | No | `latest` | Docker image tag from `ghcr.io/pedroliu1999/actual-mcp` (used by `docker-compose.yml`, e.g. `0.1.0`). |
| `DATA_DIR` | **Yes** (Docker)<br>No (Vercel) | `/data` (Docker)<br>`/tmp` (Vercel) | Directory storing `budget-cache/` and (in file-backed mode) `oauth-tokens.json`. |
| `OAUTH_ADMIN_PASSWORD` | **Yes** | — | Admin passphrase prompted on the HTML consent screen (`GET /authorize`) to approve an OAuth grant. |
| `OAUTH_ALLOWED_REDIRECT_URIS` | No | `http://localhost,http://127.0.0.1` | Comma-separated list of allowed OAuth redirect URIs. Loopback hosts match any ephemeral port per RFC 8252. Non-loopback URIs must use `https://`; trailing slashes match subpath prefixes. |
| `UPSTASH_REDIS_REST_URL` | **Yes** (Vercel)<br>No (Docker) | — | Upstash Redis REST URL for the Redis Token Store and distributed rate limiting. `KV_REST_API_URL` (from Vercel Marketplace) is also accepted automatically. |
| `UPSTASH_REDIS_REST_TOKEN` | **Yes** (Vercel)<br>No (Docker) | — | Upstash Redis REST token paired with `UPSTASH_REDIS_REST_URL`. `KV_REST_API_TOKEN` is also accepted automatically. |
| `ACTUAL_SERVER_URL` | **Yes** | — | URL of your self-hosted Actual Budget Sync Server (e.g. `http://host.docker.internal:5006` in Docker or `https://actual.example.com` on Vercel). Trailing slash is stripped. |
| `ACTUAL_PASSWORD` | **Yes** | — | Password used to authenticate with your Actual Budget Sync Server. |
| `ACTUAL_SYNC_ID` | **Yes** | — | Sync ID (UUID) of the Target Budget (*Settings → Show advanced settings → Sync ID*). |
| `ACTUAL_ENCRYPTION_PASSWORD` | No | — | End-to-end encryption password for the Target Budget. Leave empty if unencrypted. |
| `SYNC_TTL_SECONDS` | No | `30` | Coalesced Sync freshness window in seconds (`>= 0`) for read tools. Set to `0` to sync on every read. |

---

## Vercel-Injected Variables

When running on Vercel (`VERCEL=1` or `VERCEL=true`), `src/config.ts` automatically reads:
- `VERCEL_ENV`, `VERCEL_PROJECT_PRODUCTION_URL`, and `VERCEL_URL` to derive `PUBLIC_URL` (if `PUBLIC_URL` is unset).
- `KV_REST_API_URL` / `KV_REST_API_TOKEN` as fallbacks for `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`.

---

## Security Best Practices

1. **Use a strong `OAUTH_ADMIN_PASSWORD`**: Anyone with this passphrase can approve an OAuth grant on `/authorize`. Use a unique, high-entropy passphrase.
2. **Keep `OAUTH_ALLOWED_REDIRECT_URIS` minimal**: Only include redirect URIs for AI clients you actually use. Non-loopback URIs are strictly enforced to use `https://`.
3. **Never expose Docker port `3000` publicly**: Keep `127.0.0.1:${PORT:-3000}:3000` in `docker-compose.yml` and terminate TLS via Cloudflare Tunnel or a reverse proxy.
4. **Protect `.env` and `./data/oauth-tokens.json`**: Set restrictive permissions (`chmod 600 .env`) and never commit `.env` to version control.
5. **Prefer Redis in multi-instance or serverless setups**: If `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are both set, `actual-mcp` uses Redis for both OAuth tokens and rate limiting—even in Docker.
