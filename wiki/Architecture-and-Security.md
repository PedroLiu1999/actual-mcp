# Architecture & Security

`actual-mcp` is a self-contained Express + TypeScript application that bridges `@actual-app/api` (`loot-core`) and AI assistants over **Streamable HTTP** (`POST /mcp`), protected by an **Embedded OAuth 2.1 Server**.

---

## High-Level Architecture

![actual-mcp Architecture](https://raw.githubusercontent.com/PedroLiu1999/actual-mcp/main/docs/assets/architecture.svg)

---

## Transport: Streamable HTTP (`POST /mcp`)

- Every MCP request is handled statelessly per request via `StreamableHTTPServerTransport` (`enableJsonResponse: true`, `sessionIdGenerator: undefined`), making it compatible with both long-running Docker containers and Vercel serverless functions.
- `GET /mcp` and `DELETE /mcp` return `405 Method Not Allowed` with a JSON-RPC `-32000` error payload.
- All `POST /mcp` requests require a valid OAuth 2.1 Bearer token (`requireBearerAuth`) advertising `/.well-known/oauth-protected-resource/mcp`.

---

## Embedded OAuth 2.1 Server

`actual-mcp` embeds a single-tenant OAuth 2.1 Authorization & Resource Server using `@modelcontextprotocol/sdk`'s `mcpAuthRouter`:

- **Discovery Endpoints**:
  - `GET /.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp`
  - `GET /.well-known/oauth-authorization-server`
- **Dynamic Client Registration (`POST /register`)**: Implements RFC 7591 and normalizes client formatting quirks (singular `redirect_uri`, comma-separated lists, `scopes` arrays, empty URL fields). Supports `none` (public PKCE), `client_secret_post`, and `client_secret_basic`.
- **PKCE (`S256`) & Consent (`GET / POST /authorize`)**: Requires `S256` code challenge and validates `OAUTH_ADMIN_PASSWORD` on the HTML consent screen.
- **Strict Redirect URI Allowlist**: `isAllowedRedirectUri()` enforces `https://` for all non-loopback URIs, allows dynamic ports on `http://localhost` and `http://127.0.0.1` (RFC 8252), and supports prefix matching when an allowed URI ends with `/` (e.g. Google Gemini and ChatGPT callbacks).
- **Token Lifetimes**:
  - **Access Token**: `3600` seconds (1 hour).
  - **Refresh Token**: `365` days (`31536000` seconds) with sliding expiration and non-rotating refresh semantics so AI clients stay connected across restarts.

---

## Token Store & Rate Limiting

`actual-mcp` selects the storage backend automatically based on environment variables:

| Backend | Used When | Token Store | Rate Limiting |
| :--- | :--- | :--- | :--- |
| **Upstash Redis** | `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_*`) are set (required on Vercel) | `RedisTokenStore` (`src/auth/redisTokenStore.ts`) | Distributed `RedisRateLimitStore` (`src/auth/rateLimitStore.ts`) |
| **File-Backed** | Docker / VPS without Redis | `FileTokenStore` (`${DATA_DIR}/oauth-tokens.json`) | In-memory `express-rate-limit` store |

### Endpoint Rate Limits (`src/app.ts`)

| Endpoint | Window | Max Requests | Redis Key Prefix |
| :--- | :--- | :---: | :--- |
| `POST /authorize` | 15 minutes | `10` | `rl:authorize:` |
| `POST /register` | 15 minutes | `5` | `rl:register:` |
| `POST /token` | 1 minute | `30` | `rl:token:` |
| `POST /revoke` | 1 minute | `30` | `rl:revoke:` |

### HTTP Security Hardening
- `hostHeaderValidation` restricts incoming `Host` headers to `PUBLIC_URL`'s hostname, `VERCEL_URL` (if set), `localhost`, `127.0.0.1`, and `[::1]`.
- Security headers set on every response: `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`, and `X-Content-Type-Options: nosniff`.

---

## Single-Budget Mutex & Coalesced Sync Cache

Because `@actual-app/api` maintains a single global SQLite connection per process:
- All gateway operations serialize through a **FIFO async mutex** (`src/gateway/actualBudgetGateway.ts`) so concurrent MCP tool calls never corrupt the local SQLite state.
- **Coalesced Sync**: Read tools reuse the local `budget-cache/` if synced within `SYNC_TTL_SECONDS` (default `30s`), unless `forceSync: true` is passed. Write tools always sync immediately before and after mutating.
- **Vercel Serverless**: `api/index.ts` initializes the Budget Gateway lazily on first request and caches into `/tmp/budget-cache` for the lifetime of the warm serverless instance.

---

## Architecture Decision Records (ADRs)

| ADR | Title |
| :--- | :--- |
| [ADR 0001](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0001-embedded-single-tenant-oauth.md) | Embedded Single-Tenant OAuth 2.1 Server for Gemini Connector |
| [ADR 0002](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0002-single-budget-mutex-and-cache.md) | Single-Budget FIFO Mutex and Local Budget Cache |
| [ADR 0003](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0003-container-image-distribution-and-ci.md) | Container Image Distribution and CI/CD Pipeline |
| [ADR 0004](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0004-extended-mcp-tool-suite.md) | Extended MCP Tool Suite for Budget Lifecycle and Bank Sync |
| [ADR 0005](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0005-schedules-and-rules-mcp-tools.md) | Schedules and Rules MCP Tools Suite |
| [ADR 0006](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0006-public-client-pkce-oauth.md) | Public Client PKCE OAuth and Explicit Redirect Allowlist |
| [ADR 0007](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0007-dynamic-client-registration.md) | RFC 7591 Dynamic Client Registration and Well-Known Callback Allowlist Defaults |
| [ADR 0008](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0008-confidential-and-public-client-oauth.md) | Support Both Public and Confidential Clients in Dynamic Client Registration |
| [ADR 0009](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0009-explicit-env-redirect-allowlist-and-registration-resilience.md) | Explicit Environment Redirect Allowlist, Google Base Matching, and Registration Normalization |
| [ADR 0010](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0010-consolidated-resource-facades.md) | Consolidated Deep Resource Facades for Agent Ergonomics |
| [ADR 0011](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0011-query-and-budget-entity-resolution.md) | In-Process Entity Resolution Across Query and Budget Seams |
| [ADR 0012](https://github.com/PedroLiu1999/actual-mcp/blob/main/docs/adr/0012-vercel-serverless-deployment-and-redis-token-store.md) | Vercel Serverless Deployment, Redis Token Store, and Ephemeral Budget Cache |
