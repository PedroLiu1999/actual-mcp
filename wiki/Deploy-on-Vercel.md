# Deploy on Vercel

Deploy `actual-mcp` to Vercel's serverless platform with **Upstash Redis** for persistent OAuth state and distributed rate limiting—no VPS or Docker host required for the MCP server itself.

## Prerequisites

1. **Publicly Reachable HTTPS Actual Sync Server**:
   - `ACTUAL_SERVER_URL` **must** be reachable over `https://` from Vercel's serverless runtime (e.g., a hosted Actual instance or your own `actual-server` exposed via Cloudflare Tunnel).
   - Private addresses such as `http://localhost:5006` or `http://host.docker.internal:5006` will **not** work on Vercel.
2. **Budget Sync ID**: Found in Actual Budget under **Settings → Show advanced settings → Sync ID**.
3. **Vercel Account** with access to the Vercel Marketplace (for the free-tier Upstash Redis integration).

---

## Option 1: One-Click Deploy with Vercel

Click the button below to clone the repository, attach Upstash Redis automatically, and configure required environment variables:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FPedroLiu1999%2Factual-mcp&project-name=actual-mcp&repository-name=actual-mcp&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22upstash%22%2C%22productSlug%22%3A%22upstash-kv%22%2C%22protocol%22%3A%22storage%22%7D%5D&env=ACTUAL_SERVER_URL,ACTUAL_PASSWORD,ACTUAL_SYNC_ID,OAUTH_ADMIN_PASSWORD,OAUTH_ALLOWED_REDIRECT_URIS)

During setup:
1. Attach the **Upstash Redis** integration when prompted (this automatically sets `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`, or `KV_REST_API_URL` / `KV_REST_API_TOKEN`—both naming conventions are accepted).
2. Fill in the prompted environment variables:
   - `ACTUAL_SERVER_URL`: Public `https://` URL of your Actual Sync Server.
   - `ACTUAL_PASSWORD`: Password for your Actual Sync Server.
   - `ACTUAL_SYNC_ID`: UUID of your Target Budget.
   - `OAUTH_ADMIN_PASSWORD`: Strong passphrase for the `/authorize` consent screen.
   - `OAUTH_ALLOWED_REDIRECT_URIS`: Comma-separated allowed OAuth redirect URIs (see [Connecting AI Clients](Connecting-AI-Clients)).
3. *(Optional)* If your budget uses end-to-end encryption, add `ACTUAL_ENCRYPTION_PASSWORD` in **Vercel Project Settings → Environment Variables** after import and redeploy.

---

## Option 2: Manual Vercel CLI Deployment

```bash
git clone https://github.com/PedroLiu1999/actual-mcp.git
cd actual-mcp
npm install
npx vercel link
npx vercel install upstash
```

Configure environment variables via `vercel env add`:

```bash
vercel env add ACTUAL_SERVER_URL production
vercel env add ACTUAL_PASSWORD production
vercel env add ACTUAL_SYNC_ID production
vercel env add OAUTH_ADMIN_PASSWORD production
vercel env add OAUTH_ALLOWED_REDIRECT_URIS production
# Optional if budget is encrypted:
# vercel env add ACTUAL_ENCRYPTION_PASSWORD production
```

Deploy to production:

```bash
npx vercel --prod
```

---

## Vercel Environment Behavior

- **`PUBLIC_URL` (Auto-derived)**: Leave `PUBLIC_URL` unset on Vercel unless you bind a custom domain. `src/config.ts` automatically derives `PUBLIC_URL` from `VERCEL_PROJECT_PRODUCTION_URL` (in production) or `VERCEL_URL` (in preview deployments).
- **`DATA_DIR` (Auto-defaults to `/tmp`)**: Leave `DATA_DIR` unset on Vercel. When `VERCEL=1` or `VERCEL=true`, `DATA_DIR` automatically resolves to `/tmp`, placing the Budget Cache at `/tmp/budget-cache`.
- **Upstash Redis**: Required on Vercel. Startup validation fails if neither `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` nor `KV_REST_API_URL`/`KV_REST_API_TOKEN` is present.
- **Function Configuration (`vercel.json`)**: All routes rewrite to `api/index.ts` with `maxDuration: 60` seconds and `docs/assets/logo/dist/**` bundled for `/logo.png`, `/logo.svg`, `/favicon.ico`, and `/apple-touch-icon.png`.

---

## Ephemeral `/tmp` Cache & Limitations vs. Docker

| Aspect | Vercel Serverless | Docker / VPS |
| :--- | :--- | :--- |
| **Cold Start Behavior** | `api/index.ts` initializes lazily on first request; first MCP tool call downloads the Target Budget into `/tmp/budget-cache` | Target Budget is downloaded at container startup and persisted in `/data/budget-cache` |
| **Budget Cache Persistence** | Ephemeral per warm serverless instance; cleared when the instance recycles | Persistent across container restarts |
| **Token Store & Rate Limits** | Stored in Upstash Redis (shared across all serverless instances) | Stored in `/data/oauth-tokens.json` + in-memory rate limits |
| **Execution Timeout** | 60-second `maxDuration` per request (large initial `downloadBudget()` or slow bank syncs must finish within 60s) | No serverless timeout |
| **Sync Server Requirement** | Must be publicly reachable over `https://` | Can connect to `http://host.docker.internal:5006` on the same host |

---

## Verify Deployment

1. Check the health endpoint:

```bash
curl -s https://<your-app>.vercel.app/healthz | jq .
```

2. Check OAuth metadata discovery:

```bash
curl -s https://<your-app>.vercel.app/.well-known/oauth-authorization-server | jq .
```

3. Connect your AI client to `https://<your-app>.vercel.app/mcp` following [Connecting AI Clients](Connecting-AI-Clients).
