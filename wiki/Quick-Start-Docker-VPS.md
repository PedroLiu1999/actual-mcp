# Quick Start: Docker / VPS

Run `actual-mcp` as a single self-contained Docker container alongside your self-hosted Actual Budget Sync Server (`actual-server`) and Cloudflare Tunnel (`cloudflared`).

## Prerequisites

1. **Docker & Docker Compose v2** installed on your VPS or home server.
2. **Actual Budget Sync Server** (`actual-server`) running and reachable (typically on port `5006`).
3. **Budget Sync ID**: In Actual Budget, open **Settings → Show advanced settings → Sync ID** and copy the UUID.
4. **Public HTTPS Tunnel**: A Cloudflare Tunnel (`cloudflared`) or reverse proxy to expose `127.0.0.1:3000` over `https://` (required for remote AI clients and OAuth 2.1).

---

## Option 1: Interactive Setup Wizard (Recommended)

You do not need to clone the repository. Run the interactive wizard in a dedicated directory:

```bash
mkdir -p actual-mcp && cd actual-mcp && bash -c "$(curl -fsSL https://raw.githubusercontent.com/PedroLiu1999/actual-mcp/main/scripts/setup-wizard.sh)"
```

The wizard walks you through every step:
1. Downloads `docker-compose.yml` and creates the persistent `./data` directory.
2. Configures `PUBLIC_URL` and the host loopback `PORT` (default `3000`).
3. Prompts for `OAUTH_ADMIN_PASSWORD` to protect the `/authorize` consent screen.
4. Lets you select your AI clients (**Google Gemini**, **Claude**, **Cursor**, **ChatGPT / OpenAI**, or **Custom**) and populates `OAUTH_ALLOWED_REDIRECT_URIS`.
5. Configures `ACTUAL_SERVER_URL`, `ACTUAL_PASSWORD`, `ACTUAL_SYNC_ID`, and optional `ACTUAL_ENCRYPTION_PASSWORD`.
6. Pulls `ghcr.io/pedroliu1999/actual-mcp:latest` and starts the container (`docker compose up -d`).
7. Verifies both local (`http://127.0.0.1:3000/healthz`) and public (`${PUBLIC_URL}/healthz`) health endpoints.
8. Prints tailored connection instructions for each selected AI client.

---

## Option 2: Manual Docker Compose Setup

### 1. Clone the repository and create `./data`

```bash
git clone https://github.com/PedroLiu1999/actual-mcp.git
cd actual-mcp
mkdir -p data
cp .env.example .env
```

### 2. Configure `.env`

Edit `.env` and set the required values:

- `PUBLIC_URL`: Your public HTTPS origin without a trailing slash (e.g. `https://actual-mcp.yourdomain.com`).
- `OAUTH_ADMIN_PASSWORD`: A strong passphrase for the browser OAuth consent screen.
- `OAUTH_ALLOWED_REDIRECT_URIS`: Comma-separated allowed redirect URIs (see [Connecting AI Clients](Connecting-AI-Clients)).
- `ACTUAL_SERVER_URL`:
  - If `actual-server` runs on the same VPS host (e.g. `127.0.0.1:5006:5006`), use `http://host.docker.internal:5006`. `docker-compose.yml` automatically maps `host.docker.internal` to `host-gateway`.
  - If `actual-server` uses HTTPS with a self-signed certificate, connect over local HTTP via `host.docker.internal` or mount your CA certificate and set `NODE_EXTRA_CA_CERTS`.
- `ACTUAL_PASSWORD`: Password for your Actual Budget Sync Server.
- `ACTUAL_SYNC_ID`: UUID of your Target Budget.
- `ACTUAL_ENCRYPTION_PASSWORD`: Optional end-to-end encryption password (leave empty if unencrypted).

### 3. Start the container

Pull and run the prebuilt multi-arch image (`linux/amd64`, `linux/arm64`) from GitHub Container Registry:

```bash
docker compose pull
docker compose up -d
```

Or build locally from source:

```bash
docker compose up -d --build
```

---

## Verify `/healthz`

Check that the container is healthy and the Target Budget has downloaded and synced:

```bash
curl -s http://127.0.0.1:3000/healthz | jq .
```

Expected response:

```json
{
  "status": "ok",
  "targetBudget": {
    "ready": true,
    "lastSyncedAt": "2026-11-04T18:00:00.000Z"
  }
}
```

---

## Expose Over HTTPS with Cloudflare Tunnel

`docker-compose.yml` binds strictly to `127.0.0.1:${PORT:-3000}:3000`, so `actual-mcp` is never exposed directly on your VPS's public IP. Route traffic through `cloudflared`:

### Option A: Cloudflare Zero Trust Dashboard

1. Open **Cloudflare Zero Trust Dashboard → Networks → Tunnels**.
2. Select your tunnel → **Configure → Public Hostname → Add a public hostname**.
3. Set:
   - **Subdomain**: `actual-mcp`
   - **Domain**: `yourdomain.com`
   - **Service Type**: `HTTP`
   - **URL**: `127.0.0.1:3000` (or `host.docker.internal:3000` if `cloudflared` runs in Docker)

### Option B: Local `/etc/cloudflared/config.yml`

Add an ingress rule above the catch-all `http_status:404` rule:

```yaml
ingress:
  - hostname: actual-mcp.yourdomain.com
    service: http://127.0.0.1:3000
  - service: http_status:404
```

Then create the DNS route and restart `cloudflared`:

```bash
cloudflared tunnel route dns <your-tunnel-name> actual-mcp.yourdomain.com
sudo systemctl restart cloudflared
```

> **Important (Cloudflare WAF / Bot Fight Mode):** Google Gemini sends outbound MCP requests with `User-Agent: Google`. Ensure Cloudflare Bot Fight Mode or custom WAF rules do **not** present CAPTCHA or JavaScript challenges on `/mcp`, `/authorize`, `/token`, `/revoke`, `/register`, or `/.well-known/*`.

Verify external OAuth discovery over HTTPS:

```bash
curl -s https://actual-mcp.yourdomain.com/.well-known/oauth-protected-resource | jq .
curl -s https://actual-mcp.yourdomain.com/.well-known/oauth-authorization-server | jq .
```

---

## Updating & Backups

### Updating to a newer version

```bash
cd actual-mcp
docker compose pull
docker compose up -d
```

To pin a specific release tag instead of `latest`, set `ACTUAL_MCP_VERSION=0.1.0` (matching a tag on [Releases](https://github.com/PedroLiu1999/actual-mcp/releases)) in `.env`.

### Backing up persistent data

All container state lives in `./data` (mounted to `/data` inside the container):
- `./data/oauth-tokens.json`: Registered OAuth clients, access tokens, and refresh tokens.
- `./data/budget-cache/`: Local SQLite Budget Cache downloaded from your Sync Server.

Back up `./data/oauth-tokens.json` and `.env` so AI clients do not need to re-authorize after a server migration.
