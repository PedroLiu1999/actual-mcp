# Troubleshooting & FAQ

## OAuth & AI Client Connection Issues

### `invalid_redirect_uri` or redirect URI rejected during `/register` or `/authorize`
- **Cause**: The AI client's `redirect_uri` is not covered by `OAUTH_ALLOWED_REDIRECT_URIS`.
- **Fix**:
  1. Check your server logs—`actual-mcp` logs incoming `/register` payloads and rejected redirect URIs.
  2. Add the client's callback URI (or prefix ending in `/`, e.g. `https://oauth-redirect.googleusercontent.com/r/`) to `OAUTH_ALLOWED_REDIRECT_URIS`.
  3. Non-loopback URIs **must** use `https://`. Loopback URIs (`http://localhost`, `http://127.0.0.1`) match any port automatically.
  4. Restart the container (`docker compose up -d`) or redeploy on Vercel after updating the env var.

### Google Gemini fails to connect through Cloudflare Tunnel
- **Cause**: Cloudflare Bot Fight Mode or WAF rules are challenging requests with `User-Agent: Google`.
- **Fix**: Add a WAF skip rule in Cloudflare for `/mcp`, `/authorize`, `/token`, `/revoke`, `/register`, and `/.well-known/*` so CAPTCHA or JS challenges are not served to Google's MCP fetcher.

### `429 Too Many Requests` on `/authorize`, `/register`, or `/token`
- **Cause**: Built-in rate limiting triggered (`10` requests/15m on `POST /authorize`, `5` requests/15m on `POST /register`, `30` requests/1m on `POST /token` and `POST /revoke`).
- **Fix**: Wait for the rate-limit window to reset (check `RateLimit-Reset` response header). On Vercel/Redis, keys are prefixed with `rl:authorize:`, `rl:register:`, `rl:token:`, and `rl:revoke:`.

---

## Actual Budget Sync & Encryption Issues

### `targetBudget.ready` is `false` or startup fails connecting to `ACTUAL_SERVER_URL`
- **Docker / VPS**:
  - Verify `actual-server` is running and reachable from the container:
    ```bash
    docker compose exec actual-mcp node -e "fetch(process.env.ACTUAL_SERVER_URL).then(r => console.log(r.status)).catch(console.error)"
    ```
  - If `actual-server` is bound to `127.0.0.1:5006` on the host, set `ACTUAL_SERVER_URL=http://host.docker.internal:5006`.
  - If `actual-server` uses HTTPS with a self-signed cert, connect over local HTTP via `host.docker.internal` or mount the CA cert and set `NODE_EXTRA_CA_CERTS`.
- **Vercel**:
  - `http://localhost` and `http://host.docker.internal` are unreachable from Vercel's cloud runtime. `ACTUAL_SERVER_URL` **must** be a publicly reachable `https://` URL (e.g. via Cloudflare Tunnel).

### Wrong `ACTUAL_SYNC_ID` or `ACTUAL_ENCRYPTION_PASSWORD`
- **Verify Sync ID**: In Actual Budget, go to **Settings → Show advanced settings → Sync ID** (it is a UUID, not the budget display name).
- **Encrypted Budgets**: If your budget uses end-to-end encryption, `ACTUAL_ENCRYPTION_PASSWORD` must be set. On Vercel's one-click deploy, `ACTUAL_ENCRYPTION_PASSWORD` is not prompted upfront—add it in **Vercel Project Settings → Environment Variables** and redeploy.

---

## Vercel-Specific Issues

### Startup error: `Upstash Redis credentials ... are required on Vercel`
- **Cause**: Neither `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` nor `KV_REST_API_URL`/`KV_REST_API_TOKEN` is configured.
- **Fix**: Attach Upstash Redis from the Vercel Marketplace (`vercel install upstash`) and redeploy.

### First tool call after idle is slower (Cold Start)
- **Cause**: `api/index.ts` lazily initializes the Budget Gateway on first invocation and downloads the Target Budget into ephemeral `/tmp/budget-cache`.
- **Behavior**: Subsequent calls on the warm instance reuse `/tmp/budget-cache` within `SYNC_TTL_SECONDS` (default `30s`).

---

## Docker Permissions & Debugging

### Volume permission errors on `./data`
- **Cause**: The container cannot write to `./data/oauth-tokens.json` or `./data/budget-cache`.
- **Fix**: Ensure `./data` exists and is writable by the container user (`mkdir -p data && chmod 755 data`, or adjust ownership to match the container UID).

### Checking `/healthz` and container logs

```bash
# Check local health endpoint
curl -s http://127.0.0.1:3000/healthz | jq .

# Follow container logs
docker compose logs -f actual-mcp
```

Healthy `/healthz` output:
```json
{
  "status": "ok",
  "targetBudget": {
    "ready": true,
    "lastSyncedAt": "2026-11-04T18:00:00.000Z"
  }
}
```
