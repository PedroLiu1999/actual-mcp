# Welcome to the actual-mcp Wiki

**`actual-mcp`** is a self-contained [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server that connects a self-hosted [Actual Budget](https://actualbudget.org/) instance to AI assistants—including **Claude Desktop**, **Cursor**, **Google Gemini**, **ChatGPT**, and custom MCP clients.

It communicates over **Streamable HTTP** (`POST /mcp`) and includes an embedded **OAuth 2.1** authorization server with **PKCE** and **RFC 7591 Dynamic Client Registration**.

> **Quick Links:** [Landing Page](https://pedroliu1999.github.io/actual-mcp/) · [GitHub Repository](https://github.com/PedroLiu1999/actual-mcp) · [Releases](https://github.com/PedroLiu1999/actual-mcp/releases) · [Report an Issue](https://github.com/PedroLiu1999/actual-mcp/issues)

---

## Choose Your Deployment Target

| Feature | Docker / VPS + Cloudflare Tunnel | Vercel Serverless + Upstash Redis |
| :--- | :--- | :--- |
| **Best for** | Self-hosters running `actual-server` on a VPS or home server | Zero-infra cloud deployment without managing a VPS |
| **Actual Sync Server** | Local (`http://host.docker.internal:5006`) or remote HTTPS | **Must** be publicly reachable over `https://` |
| **Token Store & Rate Limits** | File-backed (`/data/oauth-tokens.json`) + in-memory | Upstash Redis (`UPSTASH_REDIS_REST_URL` / `TOKEN`) |
| **Budget Cache** | Persistent `/data/budget-cache` volume | Ephemeral `/tmp/budget-cache` (per warm instance) |
| **Cold Starts** | None (always-on container) | Lazy initialization on cold start (60s `maxDuration`) |
| **Setup Guide** | [Quick Start: Docker / VPS](Quick-Start-Docker-VPS) | [Deploy on Vercel](Deploy-on-Vercel) |

---

## Documentation Index

| Page | Description |
| :--- | :--- |
| [Quick Start: Docker / VPS](Quick-Start-Docker-VPS) | Prerequisites, interactive setup wizard, manual Docker Compose setup, Cloudflare Tunnel HTTPS exposure, updates, backups, and `/healthz` verification. |
| [Deploy on Vercel](Deploy-on-Vercel) | One-click Vercel + Upstash Redis deployment, manual Vercel CLI setup, environment variables, ephemeral `/tmp` cache behavior, and serverless limitations. |
| [Connecting AI Clients](Connecting-AI-Clients) | Step-by-step setup for Claude Desktop, Cursor, Google Gemini, ChatGPT, and custom MCP clients; OAuth 2.1 consent screen, `OAUTH_ALLOWED_REDIRECT_URIS`, PKCE, and DCR. |
| [Configuration Reference](Configuration-Reference) | Complete reference of all environment variables from `.env.example` and `src/config.ts`, defaults, required flags, and security best practices. |
| [MCP Tools Reference](MCP-Tools-Reference) | All 20 MCP tools grouped into Read, Deep Resource Facades, and Budget & Bank Sync—with exact parameters, safety hints, name resolution, AQL examples, and prompts. |
| [Architecture & Security](Architecture-and-Security) | Streamable HTTP transport, embedded OAuth 2.1 server, single-budget FIFO mutex & cache, Upstash Redis vs. file Token Store, rate limiting, and all 12 ADRs. |
| [Troubleshooting & FAQ](Troubleshooting-and-FAQ) | Fixes for OAuth redirect URI errors, Actual sync/encryption password issues, Vercel cold starts, rate limits, Docker permissions, and `/healthz` debugging. |
