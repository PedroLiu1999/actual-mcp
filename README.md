<div align="center">

![actual-mcp logo](https://raw.githubusercontent.com/PedroLiu1999/actual-mcp/main/docs/assets/logo/dist/actual-mcp-horizontal.svg)

</div>

<div align="center">

[![CI](https://github.com/PedroLiu1999/actual-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/PedroLiu1999/actual-mcp/actions/workflows/ci.yml)
[![Docker](https://github.com/PedroLiu1999/actual-mcp/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/PedroLiu1999/actual-mcp/actions/workflows/docker-publish.yml)
[![GitHub Release](https://img.shields.io/github/v/release/PedroLiu1999/actual-mcp?color=blue&label=version)](https://github.com/PedroLiu1999/actual-mcp/releases)
[![Node Version](https://img.shields.io/badge/node-%3E%3D22.0.0-brightgreen.svg)](https://nodejs.org/)
[![Model Context Protocol](https://img.shields.io/badge/MCP-Streamable%20HTTP-blueviolet.svg)](https://modelcontextprotocol.io/)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/pedroliu1999/actual-mcp)

<br />

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FPedroLiu1999%2Factual-mcp&project-name=actual-mcp&repository-name=actual-mcp&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22upstash%22%2C%22productSlug%22%3A%22upstash-kv%22%2C%22protocol%22%3A%22storage%22%7D%5D&env=ACTUAL_SERVER_URL,ACTUAL_PASSWORD,ACTUAL_SYNC_ID,OAUTH_ADMIN_PASSWORD,OAUTH_ALLOWED_REDIRECT_URIS)

</div>

A self-contained Model Context Protocol (MCP) server that connects a self-hosted [Actual Budget](https://actualbudget.org/) instance to AI assistants, including Claude Desktop, Cursor, Google Gemini, and custom agents. The server communicates over Streamable HTTP (`POST /mcp`) and includes an embedded OAuth 2.1 server that supports PKCE and RFC 7591 dynamic client registration.

Supports two deployment targets:
- **Vercel Serverless**: One-click deployment using Upstash Redis for the persistent **Token Store** and distributed rate limiting, plus an ephemeral `/tmp` **Budget Cache** connected to your publicly reachable HTTPS **Sync Server**.
- **Single-user Docker / VPS**: Runs alongside `actual-server` and `cloudflared` (Cloudflare Tunnel), packaging `@actual-app/api` (`loot-core`), a local `/data` volume, and the embedded OAuth server in one Docker container.

---

## Architecture

![actual-mcp Architecture](docs/assets/architecture.svg)

---

## MCP tools reference

`actual-mcp` provides all 20 MCP tools: 10 read tools, 5 consolidated deep Resource Facades (with in-process human-readable name resolution and standardized result envelopes), and 5 budget and bank synchronization write tools. Every tool returns structured JSON in MCP text content blocks and includes safety annotations (`readOnlyHint`, `destructiveHint`).

### Read tools (`readOnlyHint: true`, `destructiveHint: false`)

<details>
<summary><strong>View read tools (10 tools)</strong></summary>

| Tool | Description | Parameters |
| :--- | :--- | :--- |
| `list_accounts` | List all accounts in the target budget with ID, name, `offbudget` flag, `closed` flag, and current balance as a decimal amount. | `forceSync?` (`boolean`) |
| `get_transactions` | Query transactions with enriched `accountName`, `categoryName`, and `payeeName` alongside IDs and decimal amounts. Accepts human-readable names or UUIDs for filters. | `account?` / `accountId?` (`string`), `startDate?` (`YYYY-MM-DD`), `endDate?` (`YYYY-MM-DD`), `category?` / `categoryId?` (`string`), `payee?` / `payeeId?` (`string`), `searchText?` (`string`, case-insensitive match on payee or notes), `limit?` (`1..500`, default `100`), `forceSync?` (`boolean`) |
| `get_spending_summary` | Aggregate transactions over a date range into a spending summary grouped by `'category'`, `'payee'`, or `'month'` with split transactions inlined. Excludes internal transfers and off-budget accounts by default. | `startDate` (`YYYY-MM-DD`, required), `endDate` (`YYYY-MM-DD`, required), `groupBy?` (`'category' \| 'payee' \| 'month'`, default `'category'`), `includeTransfers?` (`boolean`, default `false`), `includeOffBudget?` (`boolean`, default `false`), `forceSync?` (`boolean`) |
| `run_aql_query` | Execute a validated, read-only AQL query against `@actual-app/api` and convert monetary fields to decimal amounts. | `table` (`'transactions' \| 'accounts' \| 'categories' \| 'category_groups' \| 'payees' \| 'schedules' \| 'rules'`), `filter?` (`object`), `select?` (`string \| Array<string \| object>`), `groupBy?` (`string \| string[]`), `orderBy?` (`string \| object \| Array`), `limit?` (`1..1000`, default `100`), `offset?` (`number`), `splits?` (`'inline' \| 'grouped' \| 'all'`, default `'inline'`), `forceSync?` (`boolean`) |
| `list_categories` | List all category groups and their child categories (`id`, `name`, `group_id`, `is_income`, `hidden`). | `forceSync?` (`boolean`) |
| `list_payees` | List all payees (`id`, `name`, `transfer_acct`). | `forceSync?` (`boolean`) |
| `list_budget_months` | List available `YYYY-MM` budget months in the target budget. | `forceSync?` (`boolean`) |
| `get_budget_month` | Inspect a `YYYY-MM` budget month summary (`toBudget`, `totalIncome`, `totalBudgeted`, `totalSpent`, `totalBalance`, and per-category amounts in decimal units). | `month` (`YYYY-MM`, required), `forceSync?` (`boolean`) |
| `list_schedules` | List all recurring schedules in the target budget with ID, name, rule ID, next date, completed flag, transaction posting flag, payee ID, account ID, decimal amount, amount operator, and recurrence configuration. | `forceSync?` (`boolean`) |
| `list_rules` | List all automation rules in the target budget with conditions, actions, stage, and operator, with optional payee filtering. Amounts in conditions and actions are converted to decimal amounts. | `payeeId?` (`string`), `forceSync?` (`boolean`) |

</details>

### Deep Resource Facades (`readOnlyHint: false`, `destructiveHint: true`)

<details>
<summary><strong>Consolidated entity lifecycle facades (5 tools)</strong></summary>

| Tool | Destructive | Description | Parameters |
| :--- | :---: | :--- | :--- |
| `manage_transactions` | `true` | Consolidated Resource Facade for transaction lifecycle (`action: 'create' \| 'update' \| 'delete'`). Supports batch creation (1–50 items with decimal amounts, in-process account/category/payee name resolution, and `runRules` default `true`), single or bulk updates across 1–50 transaction IDs with automatic payee creation, and single or bulk deletions. | `action` (`'create' \| 'update' \| 'delete'`, required), `account?` / `accountId?` (`string`), `transactions?` (`Array<{ date, amount, payee?, payeeName?, payeeId?, category?, categoryId?, notes?, cleared?, importedId? }>`, 1–50 items), `runRules?` (`boolean`, default `true`), `id?` (`string`), `ids?` (`string[]`, 1–50 items), `date?` (`YYYY-MM-DD`), `amount?` (`number`), `payee?` / `payeeId?` / `payeeName?` (`string \| null`), `category?` / `categoryId?` (`string \| null`), `notes?` (`string \| null`), `cleared?` (`boolean`) |
| `manage_categories` | `true` | Consolidated Resource Facade for category and category group lifecycle (`action: 'create' \| 'update' \| 'delete' \| 'move'`, `target: 'category' \| 'group'`). Resolves names or UUIDs in-process, automatically creates missing category groups on category create/move, and enforces `transferTo` when deleting non-empty categories or groups. | `action` (`'create' \| 'update' \| 'delete' \| 'move'`, required), `target?` (`'category' \| 'group'`, default `'category'`), `id?` (`string`), `name?` (`string`), `newName?` (`string`), `group?` / `groupId?` (`string`), `isIncome?` (`boolean`), `hidden?` (`boolean`), `transferTo?` / `transferCategoryId?` (`string`) |
| `manage_payees` | `true` | Consolidated Resource Facade for payee lifecycle (`action: 'create' \| 'update' \| 'delete' \| 'merge'`). Accepts human-readable payee names or UUIDs and merges duplicate payees in a single call. | `action` (`'create' \| 'update' \| 'delete' \| 'merge'`, required), `id?` / `name?` / `payee?` (`string`), `newName?` (`string`), `target?` / `targetId?` / `targetPayeeId?` (`string`), `merge?` / `mergeIds?` / `sourcePayeeIds?` (`string[]`, min 1) |
| `manage_accounts` | `true` | Consolidated Resource Facade for account lifecycle (`action: 'create' \| 'update' \| 'close' \| 'reopen'`). Accepts human-readable names or UUIDs for accounts and transfer categories, and enforces safe balance transfer on closure. | `action` (`'create' \| 'update' \| 'close' \| 'reopen'`, required), `id?` / `name?` / `account?` (`string`), `newName?` (`string`), `type?` (`'checking' \| 'savings' \| 'credit' \| 'investment' \| 'mortgage' \| 'debt' \| 'other'`), `offbudget?` (`boolean`), `initialBalance?` (`number`), `transferTo?` / `transferAccountId?` (`string`), `transferCategory?` / `transferCategoryId?` (`string`), `forced?` (`boolean`) |
| `manage_automations` | `true` | Consolidated Resource Facade for recurring schedules and automation rules (`target: 'schedule' \| 'rule'`, `action: 'create' \| 'update' \| 'delete' \| 'preview_dates'`). Resolves account, payee, category, and schedule names in-process and converts decimal amounts automatically. | `target` (`'schedule' \| 'rule'`, required), `action` (`'create' \| 'update' \| 'delete' \| 'preview_dates'`, required), `id?` / `scheduleId?` / `name?` (`string`), `account?` / `accountId?` (`string`), `payee?` / `payeeId?` (`string \| null`), `amount?` (`number \| { num1, num2 }`), `amountOp?` (`'is' \| 'isapprox' \| 'isbetween'`), `date?` (`string \| object`), `postsTransaction?` / `posts_transaction?` (`boolean`), `resetNextDate?` (`boolean`), `start?` / `end?` (`YYYY-MM-DD`), `count?` (`1..100`), `forceSync?` (`boolean`), `stage?` (`'pre' \| 'post' \| 'default' \| null`), `conditionsOp?` (`'and' \| 'or'`), `conditions?` (`Array`), `actions?` (`Array`) |

</details>

### Budget & bank sync write tools (`readOnlyHint: false`, `destructiveHint: false`)

<details>
<summary><strong>Budget envelope & bank synchronization tools (5 tools)</strong></summary>

| Tool | Destructive | Description | Parameters |
| :--- | :---: | :--- | :--- |
| `set_budget_amount` | `false` | Update a category budgeted decimal amount or overspending carryover flag in a `YYYY-MM` budget month, returning `{ previous, updated }` states. | `month` (`YYYY-MM`, required), `category` / `categoryId` (`string`, name or UUID, required), `budgeted?` (`number`), `carryover?` (`boolean`) |
| `run_bank_sync` | `false` | Trigger bank synchronization for a single account or for all linked accounts when omitted. Returns `{ updatedAccountIds, newTransactionsCount, matchedTransactionsCount, errors }`. | `account?` / `accountId?` (`string`, name or UUID) |
| `set_budget_carryover` | `false` | Set the overspending carryover flag for a category envelope in a budget month (`YYYY-MM`). When true, overspent category balance rolls into the next month. | `month` (`YYYY-MM`, required), `category` / `categoryId` (`string`, name or UUID, required), `carryover` (`boolean`, required) |
| `hold_budget_for_next_month` | `false` | Hold a decimal amount from the current month available budget for the next month. | `month` (`YYYY-MM`, required), `amount` (`number`, finite decimal amount, required) |
| `reset_budget_hold` | `false` | Reset the budget hold for a month and return held funds to the available budget. | `month` (`YYYY-MM`, required) |

</details>

---

## Quick start

To install on a VPS without cloning the repository, run the interactive setup wizard:

```bash
mkdir -p actual-mcp && cd actual-mcp && bash -c "$(curl -fsSL https://raw.githubusercontent.com/PedroLiu1999/actual-mcp/main/scripts/setup-wizard.sh)"
```

The setup wizard automates configuration:
1. Downloads `docker-compose.yml` and creates the persistent `data/` directory.
2. Configures `.env` with `PUBLIC_URL` and the loopback `PORT` (default `3000`).
3. Prompts for `OAUTH_ADMIN_PASSWORD` to protect the authorization consent screen.
4. Sets up OAuth redirect URIs for your selected AI clients, including Claude Desktop, Cursor, Google Gemini, and ChatGPT.
5. Configures the connection to your Actual Budget sync server: `ACTUAL_SERVER_URL`, server password, and `ACTUAL_SYNC_ID`.
6. Pulls the container image from GitHub Container Registry and starts the service.
7. Verifies health against local and public `/healthz` endpoints.
8. Displays tailored connection instructions for each selected AI client.

---

## Deploy with Vercel

You can deploy `actual-mcp` to Vercel's serverless platform without provisioning a VPS or Docker host:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FPedroLiu1999%2Factual-mcp&project-name=actual-mcp&repository-name=actual-mcp&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22upstash%22%2C%22productSlug%22%3A%22upstash-kv%22%2C%22protocol%22%3A%22storage%22%7D%5D&env=ACTUAL_SERVER_URL,ACTUAL_PASSWORD,ACTUAL_SYNC_ID,OAUTH_ADMIN_PASSWORD,OAUTH_ALLOWED_REDIRECT_URIS)

### Prerequisites & setup

1. **Publicly reachable HTTPS Sync Server**: `ACTUAL_SERVER_URL` must be publicly reachable over `https://` from Vercel's serverless runtime (for example, a hosted Actual instance or an `actual-server` exposed via Cloudflare Tunnel). Private `localhost` or `host.docker.internal` addresses will not work on Vercel.
2. **Upstash Redis (auto-provisioned)**: The Deploy Button prompts you to attach a free-tier Upstash Redis integration from the Vercel Marketplace (`UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`, or Vercel Marketplace's `KV_REST_API_URL`/`KV_REST_API_TOKEN` which are accepted automatically) to persist OAuth tokens, registered clients, authorization codes, and rate-limit counters across serverless instances.
3. **Zero-config `PUBLIC_URL` and `/tmp` cache**: Leave `PUBLIC_URL` and `DATA_DIR` unset on Vercel—`PUBLIC_URL` is automatically derived from your Vercel deployment URL (set `PUBLIC_URL` explicitly only if you bind a custom domain), and `DATA_DIR` defaults to `/tmp`.
4. **Prompted environment variables**:
   - `ACTUAL_SERVER_URL`: Public HTTPS URL of your Actual Budget Sync Server.
   - `ACTUAL_PASSWORD`: Password for your Actual Budget Sync Server.
   - `ACTUAL_SYNC_ID`: Sync ID of the target budget (*Settings → Show advanced settings → Sync ID*).
   - `OAUTH_ADMIN_PASSWORD`: Strong passphrase for the `/authorize` consent screen.
   - `OAUTH_ALLOWED_REDIRECT_URIS`: Comma-separated allowed OAuth redirect URIs (copy-paste Google Gemini values below).
   - `ACTUAL_ENCRYPTION_PASSWORD`: *(Optional)* End-to-end encryption password for your budget. Not prompted during the one-click deploy so unencrypted budgets can deploy directly; if your budget uses end-to-end encryption, add it in **Vercel Project Settings → Environment Variables** after import and redeploy.

### Copy-paste Google Gemini redirect URIs

Paste this value into `OAUTH_ALLOWED_REDIRECT_URIS` to allow local loopback clients and Google Gemini (production, sandbox, test, and Vertex AI):

```text
http://localhost,http://127.0.0.1,https://oauth-redirect.googleusercontent.com/r/,https://oauth-redirect.googleusercontent.com/a/,https://oauth-redirect-sandbox.googleusercontent.com/r/,https://oauth-redirect-sandbox.googleusercontent.com/a/,https://oauth-redirect-test.googleusercontent.com/r/,https://oauth-redirect-test.googleusercontent.com/a/,https://vertexaisearch.cloud.google.com/oauth-redirect
```

Once deployed, verify `GET https://<your-app>.vercel.app/healthz` returns `200 OK` and connect your AI client to `https://<your-app>.vercel.app/mcp`.

---

## Environment variables

To configure environment variables manually, copy `.env.example` to `.env`. Alternatively, run `./scripts/setup-wizard.sh`.

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `PUBLIC_URL` | Yes (Docker) / Auto (Vercel) | - | Public HTTPS origin (for example, `https://actual-mcp.example.com`, without trailing slash). Auto-derived on Vercel from `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` unless overridden for a custom domain. |
| `LOGO_URL` | No | `${PUBLIC_URL}/logo.png` | Optional custom URL for the OAuth server and protected resource `logo_uri` metadata. |
| `PORT` | No | `3000` | Port that the HTTP server listens on inside the container, mapped to host loopback in `docker-compose.yml`. |
| `ACTUAL_MCP_VERSION` | No | `latest` | Image tag from GitHub Container Registry (`ghcr.io/pedroliu1999/actual-mcp`). |
| `DATA_DIR` | Yes (Docker) / No (Vercel) | `/data` (Docker) / `/tmp` (Vercel) | Directory storing the **Budget Cache** (`budget-cache/`) and, in file-backed mode, `oauth-tokens.json`. |
| `OAUTH_ADMIN_PASSWORD` | Yes | - | Admin passphrase required on the HTML consent page (`GET /authorize`) to approve an OAuth grant. |
| `OAUTH_ALLOWED_REDIRECT_URIS` | No | `http://localhost,http://127.0.0.1` | Comma-separated list of allowed OAuth redirect URIs. Loopback ports match dynamically per RFC 8252. Code default is strictly loopback; configure remote client callbacks (such as Google Gemini) explicitly. |
| `UPSTASH_REDIS_REST_URL` | Yes (Vercel) / No (Docker) | - | Upstash Redis REST URL for the Redis **Token Store** and distributed rate limiting (auto-provisioned via Vercel Marketplace; `KV_REST_API_URL` is also accepted automatically). |
| `UPSTASH_REDIS_REST_TOKEN` | Yes (Vercel) / No (Docker) | - | Upstash Redis REST token paired with `UPSTASH_REDIS_REST_URL` (`KV_REST_API_TOKEN` is also accepted automatically). |
| `ACTUAL_SERVER_URL` | Yes | - | URL of your self-hosted Actual Budget sync server (for example, `http://host.docker.internal:5006` in Docker or a public `https://` URL on Vercel). |
| `ACTUAL_PASSWORD` | Yes | - | Password used to authenticate with your Actual Budget sync server. |
| `ACTUAL_SYNC_ID` | Yes | - | Sync ID of the target budget. Find this in Actual Budget under *Settings → Show advanced settings → Sync ID*. |
| `ACTUAL_ENCRYPTION_PASSWORD` | No | - | End-to-end encryption password for the target budget. Leave empty if unencrypted. |
| `SYNC_TTL_SECONDS` | No | `30` | Coalesced sync freshness window in seconds for read tools. |

---

## VPS deployment guide

This guide assumes your VPS already runs:
1. An Actual Budget sync server (`actual-server`, typically on port `5006`).
2. A Cloudflare Tunnel (`cloudflared`).

### Step 1: Clone and configure the environment

To clone the repository and prepare the persistent storage directory, run:

```bash
git clone git@github.com:PedroLiu1999/actual-mcp.git
cd actual-mcp
mkdir -p data
```

To configure `.env` interactively, run:

```bash
./scripts/setup-wizard.sh
```

To configure `.env` manually, copy the sample file and fill in the values:

```bash
cp .env.example .env
```

Set `OAUTH_ADMIN_PASSWORD` to a strong passphrase, then set the remaining variables:

- Set `PUBLIC_URL=https://actual-mcp.yourdomain.com`, matching the public hostname routed by `cloudflared`.
- Set `ACTUAL_SERVER_URL`:
  - When `actual-server` publishes port `5006` on the VPS host (for example, `127.0.0.1:5006:5006`), set `ACTUAL_SERVER_URL=http://host.docker.internal:5006`. `docker-compose.yml` maps `host.docker.internal` to the Docker host gateway automatically.
  - When `actual-server` uses HTTPS with a self-signed certificate, connect over local HTTP through `host.docker.internal`, or mount the CA certificate and set `NODE_EXTRA_CA_CERTS`.
- Set `ACTUAL_PASSWORD` to your Actual server password.
- Set `ACTUAL_SYNC_ID` to your budget sync ID (*Settings → Show advanced settings → Sync ID* in Actual Budget).

### Step 2: Start the container

To run using the official image from GitHub Container Registry:

```bash
docker compose pull
docker compose up -d
```

To build and run locally from source:

```bash
docker compose up -d --build
```

To verify that the service is running and the target budget initialized cleanly:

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

### Step 3: Route a public hostname through Cloudflare Tunnel

Because `docker-compose.yml` binds to `127.0.0.1:${PORT:-3000}:3000` on the VPS host, `actual-mcp` is never exposed directly on the public IP address of your VPS. Traffic routes only through your Cloudflare Tunnel.

#### Option A: Cloudflare Zero Trust dashboard

1. Open the **Cloudflare Zero Trust Dashboard** → **Networks** → **Tunnels**.
2. Select your tunnel and choose **Configure** → **Public Hostname** → **Add a public hostname**.
3. Set the hostname fields:
   - **Subdomain**: `actual-mcp` (or your chosen subdomain)
   - **Domain**: `yourdomain.com`
   - **Service Type**: `HTTP`
   - **URL**: `127.0.0.1:3000` (or `host.docker.internal:3000` if `cloudflared` runs inside Docker with host gateway mapping)
4. Save the hostname.

#### Option B: Local cloudflared configuration file

Add an ingress rule to `/etc/cloudflared/config.yml` before the catch-all `http_status:404` rule:

```yaml
ingress:
  - hostname: actual-mcp.yourdomain.com
    service: http://127.0.0.1:3000
  # ... your existing ingress rules ...
  - service: http_status:404
```

Create the DNS route and reload `cloudflared`:

```bash
cloudflared tunnel route dns <your-tunnel-name> actual-mcp.yourdomain.com
sudo systemctl restart cloudflared
```

> **Cloudflare WAF and Bot Fight Mode**: Google Gemini sends outbound MCP requests with `User-Agent: Google`. Ensure Cloudflare Bot Fight Mode or custom WAF rules on `actual-mcp.yourdomain.com` do not challenge (CAPTCHA or JavaScript challenges) requests to `/mcp`, `/authorize`, `/token`, `/revoke`, `/register`, or `/.well-known/*`.

To verify external OAuth discovery over HTTPS:

```bash
curl -s https://actual-mcp.yourdomain.com/.well-known/oauth-protected-resource | jq .
curl -s https://actual-mcp.yourdomain.com/.well-known/oauth-authorization-server | jq .
```

---

## Connect AI assistants

Once your server is live (either on Vercel at `https://<your-app>.vercel.app` or via Cloudflare Tunnel at `https://actual-mcp.yourdomain.com`):

1. Add the MCP server URL in your AI client (such as Claude Desktop, Cursor, or Google Gemini):
   - **MCP server URL**: `https://actual-mcp.yourdomain.com/mcp`
2. **Client registration**: Clients that support RFC 7591 Dynamic Client Registration (such as Google Gemini) register automatically. Clients connecting directly as public OAuth 2.1 PKCE clients do not require a pre-shared client ID or client secret.
3. **Authorization**:
   - The client discovers OAuth metadata and opens `https://actual-mcp.yourdomain.com/authorize` in your browser.
   - On the consent screen, enter your `OAUTH_ADMIN_PASSWORD` and select **Approve Access**.
4. The client completes the PKCE token exchange and receives an access token. Your AI client can now invoke Actual Budget tools.

**Google Gemini**: first make sure `OAUTH_ALLOWED_REDIRECT_URIS` contains the Gemini callback prefixes above and that `https://actual-mcp.yourdomain.com/.well-known/oauth-authorization-server` returns `200` with a `registration_endpoint`. Then open [gemini.google.com](https://gemini.google.com) → **Settings → Connected Apps → Add a custom app**, enter `https://actual-mcp.yourdomain.com/mcp`, and leave OAuth Client ID and Client secret empty (Gemini registers itself via `POST /register`). Approve access on the consent screen with `OAUTH_ADMIN_PASSWORD`. Use [Gemini Developer Mode](https://gemini.google.com/devmode) to inspect the Event Log if something fails.

---

## Local development and verification

Development requires Node.js 22.0.0 or later.

```bash
# Install dependencies
npm install

# Run the test suite (Vitest)
npm test

# Run TypeScript typechecking
npm run typecheck

# Compile TypeScript to dist/
npm run build
```

### Continuous integration

Automated GitHub Actions workflows run on pushes, pull requests, and release tags:
- **CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)): Runs `npm ci`, `npm run typecheck`, `npm test`, and `npm run build` across Node.js `22.x` and `24.x` on pushes to `main` or `v*.*.*` tags and pull requests targeting `main`.
- **Container publishing** ([`.github/workflows/docker-publish.yml`](.github/workflows/docker-publish.yml)): Validates Docker builds on pull requests to `main`, and builds/pushes multi-architecture (`linux/amd64`, `linux/arm64`) images to GitHub Container Registry on `v*.*.*` tag pushes and manual `workflow_dispatch`.
- **Release** ([`.github/workflows/release.yml`](.github/workflows/release.yml)): Publishes a GitHub Release with generated release notes when a `v*.*.*` tag is pushed.

---

## Brand and logo assets

The official `actual-mcp` brand identity ("The Agent Spark") is located in [`docs/assets/logo/`](docs/assets/logo/):
- **Brand guidelines**: [`docs/assets/logo/BRAND-GUIDELINES.md`](docs/assets/logo/BRAND-GUIDELINES.md)
- **Vector and raster assets**: [`docs/assets/logo/dist/`](docs/assets/logo/dist/) (SVG masters, PNG ladders, PWA icons, favicon.ico)
- **Interactive presentation board**: [`docs/assets/logo/presentation.html`](docs/assets/logo/presentation.html)
