Status: ready-for-agent

# Specification: Deploy Actual MCP to Vercel

## Problem Statement

Today, running `actual-mcp` requires provisioning and maintaining a Docker host or VPS, configuring a reverse proxy or tunnel (such as Cloudflare Tunnel) for public HTTPS access, and managing a persistent disk volume for `/data`. Even for users whose **Sync Server** is already hosted or publicly reachable (for example, via PikaPods or an existing tunnel), standing up a separate always-on container host just to run `actual-mcp` adds unnecessary operational overhead.

Deploying the current server directly to Vercel Serverless Functions fails for four reasons:
1. **Ephemeral filesystem**: Local disk is not shared across serverless instances and is wiped on cold starts, so the file-backed **Token Store** drops issued access tokens, non-rotating refresh tokens, and RFC 7591 dynamically registered clients.
2. **In-memory OAuth state**: In-flight authorization codes and rate-limit counters live in process memory. When `POST /authorize` and `POST /token` (or repeated brute-force attempts) hit different serverless instances, OAuth handshakes fail and rate limiting is bypassed.
3. **First-deploy `PUBLIC_URL` chicken-and-egg**: `PUBLIC_URL` is strictly required at startup, but on a first-time Vercel deploy the operator does not yet know their generated `.vercel.app` domain.
4. **Eager startup initialization**: The server currently kicks off `downloadBudget()` eagerly when starting, which is unsuitable for stateless serverless function invocations.

## Solution

Add Vercel as a second first-class deployment target alongside the existing Docker/VPS setup, enabling zero-server, free-tier hosting with one-click deployment:
- **Serverless entrypoint & Vercel configuration**: Expose a serverless Express handler and configure Vercel routing and a 60-second function timeout (`maxDuration: 60`) to accommodate cold-start `downloadBudget()` and `runBankSync()` calls, while keeping the container/VPS runtime and artifacts intact.
- **Upstash Redis Token Store & distributed rate limiting**: Abstract the **Token Store** behind an asynchronous interface with two backends: the existing file-backed store for Docker/local deployments, and an Upstash Redis backend (free tier via Vercel Marketplace, auto-provisioned via a "Deploy with Vercel" button) for Vercel. Store in-flight authorization codes and dynamically registered clients in the **Token Store**, and back OAuth endpoint rate limiters with Upstash Redis when Redis is configured.
- **Ephemeral `/tmp` Budget Cache**: Default `DATA_DIR` to `/tmp` on Vercel and lazily initialize the **Target Budget** on the first `/mcp` request, reusing the warm `/tmp` **Budget Cache** with **Coalesced Sync** across warm invocations and re-downloading from the publicly reachable HTTPS **Sync Server** on cold starts.
- **Automatic `PUBLIC_URL` derivation & host validation**: Derive `PUBLIC_URL` from Vercel system environment variables when unset (while honoring an explicit `PUBLIC_URL` override), and allow both production and preview Vercel hostnames in host header validation.
- **One-click Deploy Button & guide**: Add a "Deploy with Vercel" button (bundling Upstash Redis provisioning and required environment variable prompts) and a Vercel setup guide to the project documentation.

## User Stories

1. As a self-hosted Actual Budget user, I want to click a "Deploy with Vercel" button in the README, so that I can deploy `actual-mcp` without provisioning or maintaining a VPS or Docker host.
2. As a deploying user, I want the "Deploy with Vercel" flow to automatically prompt me to attach a free-tier Upstash Redis database and fill in my **Sync Server** credentials, so that persistent OAuth storage is provisioned alongside the app.
3. As a first-time Vercel deployer, I want `PUBLIC_URL` to be automatically derived from my Vercel production or preview URL when I leave it unset, so that I do not hit a chicken-and-egg configuration failure before my domain exists.
4. As a user with a custom domain on Vercel, I want an explicit `PUBLIC_URL` environment variable to override the auto-derived Vercel URL, so that OAuth metadata and resource identifiers advertise my custom domain.
5. As a developer testing a Vercel preview deployment, I want requests carrying the preview deployment `Host` header to pass host header validation, so that I can test changes on preview URLs before promoting to production.
6. As an AI client (such as Google Gemini), I want `POST /authorize` and `POST /token` to succeed even when they land on different serverless instances, so that OAuth 2.1 authorization code handshakes never fail due to serverless scaling.
7. As an AI client user, I want my non-rotating refresh tokens and access tokens to persist across serverless cold starts and redeployments via the Redis **Token Store**, so that my AI connection stays linked without re-authenticating.
8. As an AI client implementing RFC 7591 dynamic client registration, I want my registered client metadata to persist across serverless instances in the Redis **Token Store**, so that subsequent `/authorize`, `/token`, and `/revoke` calls recognize my `client_id`.
9. As a server operator, I want the 20-client dynamic registration limit to be enforced consistently across all serverless instances, so that unauthenticated registration cannot bypass the cap.
10. As an AI client or operator, I want `POST /revoke` on Vercel to immediately invalidate the targeted access or refresh token in Redis, so that token revocation has full parity with Docker deployments.
11. As an AI client using on-the-fly public client authentication (without prior `/register`), I want allowed dynamic redirect URIs matching `OAUTH_ALLOWED_REDIRECT_URIS` to work across `/authorize` and `/token` even when handled by different serverless instances, so that OAuth flows remain reliable.
12. As a server operator, I want `/authorize` (which guards `OAUTH_ADMIN_PASSWORD`), `/register`, `/token`, and `/revoke` rate limits to be shared across serverless instances via Upstash Redis, so that brute-force protection holds under serverless concurrency.
13. As a Vercel deployer who forgot to attach Upstash Redis, I want the server to fail fast at startup with a clear error message explaining that Upstash Redis is required on Vercel, so that I do not suffer silent token loss on ephemeral `/tmp`.
14. As a Vercel user, I want `DATA_DIR` to default to `/tmp` automatically on Vercel, so that `@actual-app/api` can write its SQLite **Budget Cache** without manual path configuration.
15. As an AI client making MCP tool calls on a warm Vercel instance, I want the **Target Budget** to initialize lazily on the first `/mcp` request and reuse the warm `/tmp` **Budget Cache** with **Coalesced Sync**, so that subsequent requests remain fast.
16. As an AI client calling `/mcp` after a serverless cold start, I want the server to transparently re-download the **Target Budget** from the publicly reachable HTTPS **Sync Server** into `/tmp`, so that cold starts recover automatically without manual intervention.
17. As a Vercel user running a cold-start `downloadBudget()` or `runBankSync()`, I want the Vercel function timeout configured to 60 seconds (`maxDuration: 60`), so that initial budget downloads and bank syncs do not time out prematurely.
18. As a security-conscious operator, I want `OAUTH_ALLOWED_REDIRECT_URIS` to retain its loopback-only code default per ADR-0009, while having clear copy-paste values for Google Gemini and other MCP clients in the Deploy Button and README, so that remote redirect policies remain explicitly operator-controlled.
19. As an AI client fetching OAuth discovery metadata (`/.well-known/*`) or brand assets (`/logo.png`, `/favicon.ico`, `/apple-touch-icon.png`, `/logo.svg`) on Vercel, I want all metadata and icon routes to resolve with the same headers and payloads as Docker, so that client onboarding and branding work identically.
20. As an operator monitoring a Vercel deployment, I want `GET /healthz` to return `200 OK` with **Target Budget** readiness (`ready`, `lastSyncedAt`) without requiring authentication and without exposing the **Sync ID**.
21. As an existing Docker/VPS user, I want `Dockerfile`, `docker-compose.yml`, the file-backed **Token Store**, in-memory rate limiting, and eager startup initialization to continue working unchanged, so that self-hosted deployments experience zero regressions.

## Implementation Decisions

- **Dual-Target Architecture**: Preserve the existing standalone server entrypoint and Docker/VPS artifacts unchanged. Add a dedicated serverless Express entrypoint that exports the Express application for Vercel, paired with a Vercel deployment configuration that routes all incoming requests to the Express handler and sets `maxDuration` to 60 seconds.
- **Asynchronous Token Store Abstraction**: Refactor the **Token Store** contract so all operations (client registration lookup/persistence, access/refresh token persistence/lookup/revocation, and authorization code storage/consumption) are asynchronous (`Promise`-based). Provide two implementations behind this interface:
  - **File-backed Token Store**: Retains the existing JSON persistence behavior for Docker/local deployments, extended to also manage in-flight authorization codes (or keep them consistently behind the store interface) with atomic file writes.
  - **Upstash Redis Token Store**: Stores access tokens, non-rotating refresh tokens, dynamically registered clients, and single-use expiring authorization codes in Upstash Redis with appropriate TTLs, preserving the 20-client registration cap and single-use authorization code consumption semantics across serverless instances.
- **Backend Selection & Fail-Fast Policy**: When Upstash Redis credentials (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) are present, select the Redis **Token Store**. When running on Vercel (`VERCEL=1`) without Upstash Redis credentials, fail fast during configuration validation with an actionable error instructing the operator to attach Upstash Redis rather than falling back to ephemeral disk. Outside Vercel without Redis credentials, use the file-backed **Token Store**.
- **Cross-Instance OAuth Redirect URI Validation**: Ensure the Embedded OAuth Server validates redirect URIs on both `/authorize` and `/token` against the configured `OAUTH_ALLOWED_REDIRECT_URIS` allowlist policy directly (not solely via per-instance in-memory state), so on-the-fly public client flows succeed even when `/authorize` and `/token` execute on different serverless instances.
- **Distributed Rate Limiting**: Back the rate limiters on `/authorize`, `/register`, `/token`, and `/revoke` with Upstash Redis when Redis is configured (sharing request counters across serverless instances), while retaining in-memory `express-rate-limit` for Docker/local deployments.
- **Ephemeral `/tmp` Budget Cache & Lazy Initialization**: Default `DATA_DIR` to `/tmp` when running on Vercel (`VERCEL=1`) if not explicitly set. In the serverless entrypoint, omit eager startup `initialize()` so the **Target Budget** initializes lazily on the first `/mcp` tool call, reusing the warm `/tmp` **Budget Cache** via **Coalesced Sync**. Do not persist **Budget Cache** snapshots to Vercel Blob.
- **Vercel `PUBLIC_URL` Derivation & Host Header Validation**: When running on Vercel (`VERCEL=1`) and `PUBLIC_URL` is unset, derive `PUBLIC_URL` from `https://${VERCEL_PROJECT_PRODUCTION_URL}` in production (`VERCEL_ENV === 'production'`) and `https://${VERCEL_URL}` in preview/other environments; always honor an explicit `PUBLIC_URL` override when provided. Configure host header validation to allow the resolved `PUBLIC_URL` hostname as well as the current `VERCEL_URL` hostname (when present) so both production and preview URLs work seamlessly.
- **Explicit Redirect Allowlist & Documentation**: Preserve ADR-0009's loopback-only code default for `OAUTH_ALLOWED_REDIRECT_URIS`. Add a "Deploy with Vercel" button to the README that bundles the Upstash Redis Marketplace integration and prompts for required environment variables (`ACTUAL_SERVER_URL`, `ACTUAL_PASSWORD`, `ACTUAL_SYNC_ID`, `OAUTH_ADMIN_PASSWORD`, `OAUTH_ALLOWED_REDIRECT_URIS`, and optional `ACTUAL_ENCRYPTION_PASSWORD`), accompanied by a Vercel deployment guide explaining the publicly reachable HTTPS **Sync Server** requirement and copy-paste redirect URIs for Google Gemini.
- **Brand Asset Bundling**: Ensure the static brand assets (`/favicon.ico`, `/logo.png`, `/apple-touch-icon.png`, `/logo.svg`) are included in the Vercel serverless function bundle so Express serves them reliably without 404s.

## Testing Decisions

Tests should verify external, observable behavior at high-level seams rather than internal implementation details:

1. **HTTP Application Seam** (primary seam; extends existing HTTP app and OAuth Supertest suites):
   - Inject a minimal Redis client interface at the application factory boundary, backed by a lightweight in-memory fake Redis implementation in tests.
   - Verify cross-instance OAuth 2.1 behavior using **two separate Express app instances sharing one fake Redis client**:
     - RFC 7591 `POST /register` and `POST /authorize` on Instance A → `POST /token` (authorization code exchange), `POST /mcp`, refresh token exchange, and `POST /revoke` on Instance B.
     - Enforcement of the 20-client registration cap and single-use/expiring authorization codes across instances.
     - On-the-fly public client redirect URI matching across instances.
   - Verify distributed rate limiting across two separate app instances sharing one fake Redis client for `/authorize`, `/register`, `/token`, and `/revoke`, and verify Docker/local mode continues using in-memory rate limiting.
   - Verify Vercel host header validation accepts both derived production/preview hostnames and explicit `PUBLIC_URL` custom domains, and verify lazy **Target Budget** initialization on `/mcp`.
2. **Configuration Seam** (extends existing configuration validation suite):
   - Verify `DATA_DIR` defaults to `/tmp` when `VERCEL=1`.
   - Verify `PUBLIC_URL` derivation from `VERCEL_PROJECT_PRODUCTION_URL` (production) and `VERCEL_URL` (preview) when unset, and explicit `PUBLIC_URL` override precedence.
   - Verify fail-fast configuration error when `VERCEL=1` and Upstash Redis credentials are missing.
   - Verify zero regressions for existing Docker/local environment parsing.
3. **Packaging & Deployment Artifacts Seam** (extends existing packaging verification suite):
   - Verify Vercel deployment configuration defines `maxDuration: 60` and routes requests to the serverless entrypoint.
   - Verify the serverless entrypoint exports a valid Express application handler.
   - Verify the README contains the "Deploy with Vercel" button (including Upstash Redis integration) and Vercel setup instructions, while existing Docker/Compose/CI checks continue to pass.

## Out of Scope

- Persisting the **Budget Cache** SQLite files to Vercel Blob or any external object/file storage.
- Hosting the Actual Budget **Sync Server** itself on Vercel (operators must provide an existing publicly reachable HTTPS **Sync Server**).
- Stateless signed/encrypted OAuth token mode (superseded by Upstash Redis per ADR-0012).
- Multi-tenant support or managing multiple **Target Budgets** in a single deployment.
- Deprecating or removing Docker, Docker Compose, or VPS deployment support.

## Further Notes

- This specification implements [ADR-0012](../../docs/adr/0012-vercel-serverless-deployment-and-redis-token-store.md) (amending [ADR-0001](../../docs/adr/0001-embedded-single-tenant-oauth.md) and [ADR-0002](../../docs/adr/0002-single-budget-mutex-and-cache.md)) while preserving [ADR-0009](../../docs/adr/0009-explicit-env-redirect-allowlist-and-registration-resilience.md), and aligns with the updated **Token Store** and **Budget Cache** definitions in `GLOSSARY.md`.
- Vercel deployments require `ACTUAL_SERVER_URL` to be publicly reachable over HTTPS from Vercel's serverless runtime (for example, via a hosted Actual instance or Cloudflare Tunnel).
- `@actual-app/api` depends on `better-sqlite3` (a native addon); Vercel's Node.js 22 Linux x64 build/runtime environment must include it cleanly in the serverless function bundle.
