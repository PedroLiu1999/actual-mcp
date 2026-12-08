# Vercel Serverless Deployment, Redis Token Store, and Ephemeral Budget Cache

> **Status**: Accepted (Amends [ADR-0001](0001-embedded-single-tenant-oauth.md) and [ADR-0002](0002-single-budget-mutex-and-cache.md) for serverless deployments)

## Context & Decision

`actual-mcp` originally targeted self-hosted Docker/VPS deployments with a persistent local volume (`/data`) for both the **Token Store** (`oauth-tokens.json`) and the **Budget Cache**. To support one-click serverless deployment on Vercel without dropping Docker/VPS support:

1. **Dual-Target Deployment**: Preserve `Dockerfile`, `docker-compose.yml`, and `src/index.ts` for container/VPS hosts, while adding a serverless Express entrypoint, `vercel.json` (`maxDuration: 60`), and a "Deploy with Vercel" button + setup guide in `README.md`.
2. **Redis-Backed Token Store & Distributed Rate Limiting**: Abstract the **Token Store** behind an asynchronous interface with two backends:
   - `FileTokenStore` for Docker/local deployments.
   - `RedisTokenStore` (`@upstash/redis`, free tier via Vercel Marketplace, auto-provisioned via the Deploy Button) for Vercel deployments.
   Move in-flight OAuth authorization codes into the **Token Store** so `POST /authorize` → `POST /token` handshakes work across serverless instances. Back `/authorize`, `/register`, `/token`, and `/revoke` rate limiters with Upstash Redis when Redis is configured (keeping in-memory `express-rate-limit` for Docker/local). On Vercel (`VERCEL=1`), fail fast at startup if `UPSTASH_REDIS_REST_URL` or `UPSTASH_REDIS_REST_TOKEN` is missing rather than silently falling back to ephemeral `/tmp`.
3. **Ephemeral `/tmp` Budget Cache**: Default `DATA_DIR` to `/tmp` on Vercel and lazily initialize the **Target Budget** on the first `/mcp` request. Warm serverless instances reuse `/tmp/budget-cache` with **Coalesced Sync**; cold starts re-download the budget from the publicly reachable HTTPS **Sync Server**.
4. **Public URL, Host Validation, and Redirect Allowlist**: When `VERCEL=1` and `PUBLIC_URL` is unset, derive `PUBLIC_URL` from `https://${VERCEL_PROJECT_PRODUCTION_URL}` (production) or `https://${VERCEL_URL}` (preview), allowing both hostnames in `hostHeaderValidation`, while honoring an explicit `PUBLIC_URL` for custom domains. Preserve [ADR-0009](0009-explicit-env-redirect-allowlist-and-registration-resilience.md)'s loopback-only code default for `OAUTH_ALLOWED_REDIRECT_URIS` and prompt for it in the Deploy Button and README.

## Considered Options

- **Stateless signed/encrypted OAuth tokens & auth codes**: Rejected because Upstash Redis offers a free tier with one-click Marketplace provisioning during Vercel deploy, giving full parity with Docker (opaque tokens, real per-token `/revoke`, DCR client cap, and distributed rate limiting) without custom cryptographic token/DCR derivation schemes.
- **Vercel Blob for persisting Budget Cache SQLite snapshots**: Explicitly rejected to avoid stale-cache and concurrent-write hazards when the **Sync Server** is already the authoritative remote store.

## Consequences

- `TokenStore` methods become asynchronous across both `FileTokenStore` and `RedisTokenStore`.
- Vercel deployments require a publicly reachable HTTPS **Sync Server** (`ACTUAL_SERVER_URL`).
- Cold starts on Vercel incur a `downloadBudget()` round-trip into `/tmp/budget-cache`.
