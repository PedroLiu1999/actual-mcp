# Connecting AI Clients

`actual-mcp` exposes a single Streamable HTTP MCP endpoint at:

```text
https://<your-actual-mcp-domain>/mcp
```

Authentication is handled by the **Embedded OAuth Server** using **OAuth 2.1**, **PKCE (`S256`)**, and **RFC 7591 Dynamic Client Registration** (`POST /register`).

---

## How the OAuth 2.1 Flow Works

1. **Discovery**: Your AI client fetches `/.well-known/oauth-protected-resource` (or `/.well-known/oauth-protected-resource/mcp`) and `/.well-known/oauth-authorization-server`.
2. **Dynamic Client Registration (DCR)**: Clients that support RFC 7591 call `POST /register` to obtain a `client_id` (and optionally `client_secret` for confidential clients). Clients can also connect directly as public PKCE clients without pre-registration.
3. **Redirect URI Validation**: Every `redirect_uri` is checked against `OAUTH_ALLOWED_REDIRECT_URIS`:
   - **Loopback (`http://localhost`, `http://127.0.0.1`)**: Matches any ephemeral port per RFC 8252.
   - **Non-loopback URIs**: Must use `https://`. Trailing slashes (e.g. `https://oauth-redirect.googleusercontent.com/r/`) match any subpath under that prefix.
4. **Consent Screen (`GET /authorize`)**: Your browser opens the consent screen showing the requesting `client_id` and scope (`mcp:tools`). Enter your `OAUTH_ADMIN_PASSWORD` and click **Approve Access**.
5. **Token Exchange (`POST /token`)**: The client exchanges the authorization code + PKCE `code_verifier` for an access token (`3600s` TTL) and a non-rotating refresh token (`365d` sliding TTL).

---

## Client Setup Guides

### Google Gemini (Connected Apps / Vertex AI)

1. Ensure `OAUTH_ALLOWED_REDIRECT_URIS` includes all Google Gemini callback prefixes:

```text
https://oauth-redirect.googleusercontent.com/r/,https://oauth-redirect.googleusercontent.com/a/,https://oauth-redirect-sandbox.googleusercontent.com/r/,https://oauth-redirect-sandbox.googleusercontent.com/a/,https://oauth-redirect-test.googleusercontent.com/r/,https://oauth-redirect-test.googleusercontent.com/a/,https://vertexaisearch.cloud.google.com/oauth-redirect
```

   Restart (Docker) or redeploy (Vercel) after changing it.

2. Verify discovery. `https://<your-domain>/.well-known/oauth-authorization-server` must return `200 OK` with a `registration_endpoint`; Gemini requires it:

```bash
curl -s https://<your-domain>/.well-known/oauth-authorization-server | jq .registration_endpoint
```

3. Open [gemini.google.com](https://gemini.google.com) (personal Google Account, 18+, Gemini Apps Activity on) and go to **Settings → Connected Apps → Add a custom app**.
4. Enter the MCP server URL `https://<your-domain>/mcp`. Leave **OAuth Client ID** and **Client secret** empty: Gemini registers itself via `POST /register` (RFC 7591). Only use **Show more** to enter static credentials if you disabled dynamic registration.
5. Gemini opens `/authorize` in your browser. Enter your `OAUTH_ADMIN_PASSWORD` and select **Approve Access**.
6. Test it: mention the app (`@AppName`) and ask *"List my Actual Budget accounts."* Write tools show Gemini's confirmation card before they run. Once connected on the web, the app also works in the Gemini mobile app.

> **Debugging:** Use [Gemini Developer Mode](https://gemini.google.com/devmode) (`gemini.google.com/devmode`) → **+ Create new** → **Connect to an MCP server** for an **Event Log** of every JSON-RPC request, plus a **Tool Schemas** tab with **Sync schema**.
>
> **Vertex AI / Gemini Enterprise:** connect your server in Google Cloud; the `https://vertexaisearch.cloud.google.com/oauth-redirect` entry above covers its callback.
>
> **Menu names** follow [Google's current documentation](https://support.google.com/gemini/answer/17209137) and may change.

> **Cloudflare Tip:** Google Gemini sends requests with `User-Agent: Google`. Make sure Cloudflare Bot Fight Mode or WAF does not challenge `/mcp`, `/authorize`, `/token`, `/revoke`, `/register`, or `/.well-known/*`.

---

### Claude Desktop & Claude.ai

#### Option A: Claude.ai Remote MCP Connector
1. Add `https://claude.ai/api/mcp/auth_callback` to `OAUTH_ALLOWED_REDIRECT_URIS`.
2. In Claude.ai **Settings → Connectors → Add custom connector**, enter:
   - **URL**: `https://<your-domain>/mcp`
3. Complete the browser OAuth consent prompt with `OAUTH_ADMIN_PASSWORD`.

#### Option B: Claude Desktop via `mcp-remote` (Local Loopback)
If connecting from Claude Desktop via `mcp-remote`, ensure `http://localhost,http://127.0.0.1` are in `OAUTH_ALLOWED_REDIRECT_URIS` (included by default) and add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "actual-budget": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://<your-domain>/mcp"]
    }
  }
}
```

---

### Cursor

1. Ensure `http://localhost,http://127.0.0.1` are in `OAUTH_ALLOWED_REDIRECT_URIS` (included by default).
2. In Cursor **Settings → Tools & MCP → Add Custom MCP**, configure the Streamable HTTP server in `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "actual-budget": {
      "url": "https://<your-domain>/mcp"
    }
  }
}
```

3. Click **Connect** / **Authenticate** in Cursor, then approve access in the browser with `OAUTH_ADMIN_PASSWORD`.

---

### ChatGPT / OpenAI Custom GPTs

1. Add the OpenAI callback prefixes to `OAUTH_ALLOWED_REDIRECT_URIS`:

```text
https://chatgpt.com/aip/,https://chat.openai.com/aip/
```

   If you have a specific Custom GPT callback URL (e.g. `https://chatgpt.com/aip/g-<id>/oauth/callback`), you can also include it explicitly.
2. In ChatGPT **Settings → Connectors** (or Custom GPT Actions / MCP), enter `https://<your-domain>/mcp`.
3. Approve the OAuth consent prompt using `OAUTH_ADMIN_PASSWORD`.

---

### Custom MCP Clients

Any MCP client supporting **Streamable HTTP** (`POST /mcp`) and **OAuth 2.1 + PKCE (`S256`)** can connect:

1. Point the client to `https://<your-domain>/mcp`.
2. Add the client's callback URL to `OAUTH_ALLOWED_REDIRECT_URIS` (must be `https://` unless `http://localhost` or `http://127.0.0.1`).
3. Supported token endpoint auth methods (`token_endpoint_auth_methods_supported`):
   - `none` (public PKCE client)
   - `client_secret_post`
   - `client_secret_basic`
4. Scope: `mcp:tools`.

---

## Combined `OAUTH_ALLOWED_REDIRECT_URIS` Example

If you use multiple clients (local loopback + Gemini + Claude + ChatGPT), combine them as a comma-separated list:

```text
http://localhost,http://127.0.0.1,https://oauth-redirect.googleusercontent.com/r/,https://oauth-redirect.googleusercontent.com/a/,https://oauth-redirect-sandbox.googleusercontent.com/r/,https://oauth-redirect-sandbox.googleusercontent.com/a/,https://oauth-redirect-test.googleusercontent.com/r/,https://oauth-redirect-test.googleusercontent.com/a/,https://vertexaisearch.cloud.google.com/oauth-redirect,https://claude.ai/api/mcp/auth_callback,https://chatgpt.com/aip/,https://chat.openai.com/aip/
```
