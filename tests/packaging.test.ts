import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { SERVER_VERSION } from '../src/mcp/server.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseDotEnv(content: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

describe('Packaging & deployment artifacts', () => {
  it('provides a valid .env.example that passes loadConfig and documents all required and optional variables', () => {
    const envExamplePath = path.join(repoRoot, '.env.example');
    expect(fs.existsSync(envExamplePath)).toBe(true);

    const raw = fs.readFileSync(envExamplePath, 'utf8');
    const parsed = parseDotEnv(raw);

    const config = loadConfig(parsed);
    expect(config.PUBLIC_URL).toMatch(/^https:\/\//);
    expect(config.PORT).toBe(3000);
    expect(config.DATA_DIR).toBe('/data');
    expect(config.ACTUAL_SERVER_URL).toContain('host.docker.internal');
    expect(config.SYNC_TTL_SECONDS).toBe(30);

    // Ensure optional variables are also documented in .env.example
    expect(raw).toContain('ACTUAL_ENCRYPTION_PASSWORD');
    expect(raw).toContain('OAUTH_ALLOWED_REDIRECT_URIS');
    expect(raw).toContain('SYNC_TTL_SECONDS');
  });

  it('defines a multi-stage Dockerfile with node:22-bookworm-slim, tini PID 1, /data volume, and /healthz HEALTHCHECK, plus .dockerignore', () => {
    const dockerfilePath = path.join(repoRoot, 'Dockerfile');
    const dockerignorePath = path.join(repoRoot, '.dockerignore');

    expect(fs.existsSync(dockerfilePath)).toBe(true);
    expect(fs.existsSync(dockerignorePath)).toBe(true);

    const dockerfile = fs.readFileSync(dockerfilePath, 'utf8');
    const fromStages = dockerfile.match(/^FROM\s+node:22-bookworm-slim/gm) ?? [];
    expect(fromStages.length).toBeGreaterThanOrEqual(2);
    expect(dockerfile).toContain('tini');
    expect(dockerfile).toContain('ENTRYPOINT ["/usr/bin/tini", "--"]');
    expect(dockerfile).toContain('npm run build');
    expect(dockerfile).toContain('/data');
    expect(dockerfile).toContain('HEALTHCHECK');
    expect(dockerfile).toContain('http://127.0.0.1:3000/healthz');
    expect(dockerfile).toContain('dist/index.js');

    const dockerignore = fs.readFileSync(dockerignorePath, 'utf8');
    expect(dockerignore).toContain('node_modules');
    expect(dockerignore).toContain('dist');
    expect(dockerignore).toContain('.env');
    expect(dockerignore).toContain('data');
  });

  it('defines a standalone docker-compose.yml with actual-mcp service, loopback port binding, host.docker.internal mapping, ./data:/data volume, .env, and unless-stopped restart policy', () => {
    const composePath = path.join(repoRoot, 'docker-compose.yml');
    expect(fs.existsSync(composePath)).toBe(true);

    const compose = fs.readFileSync(composePath, 'utf8');
    expect(compose).toContain('actual-mcp:');
    expect(compose).toContain('127.0.0.1:${PORT:-3000}:3000');
    expect(compose).toContain('host.docker.internal:host-gateway');
    expect(compose).toContain('./data:/data');
    expect(compose).toContain('.env');
    expect(compose).toContain('restart: unless-stopped');
    expect(compose).toContain('http://127.0.0.1:3000/healthz');
  });

  it('documents architecture, all 20 consolidated MCP tools, all environment variables, VPS deployment (actual-server + cloudflared), and Google Gemini connection steps in README.md', () => {
    const readmePath = path.join(repoRoot, 'README.md');
    const readme = fs.readFileSync(readmePath, 'utf8');

    const expectedTools = [
      'list_accounts',
      'get_transactions',
      'get_spending_summary',
      'run_aql_query',
      'list_categories',
      'list_payees',
      'list_budget_months',
      'get_budget_month',
      'list_schedules',
      'list_rules',
      'manage_transactions',
      'manage_categories',
      'manage_payees',
      'manage_accounts',
      'manage_automations',
      'set_budget_amount',
      'run_bank_sync',
      'set_budget_carryover',
      'hold_budget_for_next_month',
      'reset_budget_hold',
    ];
    for (const tool of expectedTools) {
      expect(readme).toContain(tool);
    }
    expect(readme).toContain('20 MCP tools');

    const expectedEnvVars = [
      'PUBLIC_URL',
      'PORT',
      'DATA_DIR',
      'OAUTH_ADMIN_PASSWORD',
      'OAUTH_ALLOWED_REDIRECT_URIS',
      'ACTUAL_SERVER_URL',
      'ACTUAL_PASSWORD',
      'ACTUAL_SYNC_ID',
      'ACTUAL_ENCRYPTION_PASSWORD',
      'SYNC_TTL_SECONDS',
    ];
    for (const envVar of expectedEnvVars) {
      expect(readme).toContain(envVar);
    }

    expect(readme).toContain('cloudflared');
    expect(readme).toContain('actual-server');
    expect(readme).toContain('OAuth 2.1');
    expect(readme).toContain('PKCE');
  });

  it('aligns version across package.json and src/mcp/server.ts', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(SERVER_VERSION).toBe(pkg.version);
  });

  it('defines a GitHub Actions CI pipeline (.github/workflows/ci.yml) with typecheck, test, and build across supported Node versions', () => {
    const ciPath = path.join(repoRoot, '.github/workflows/ci.yml');
    expect(fs.existsSync(ciPath)).toBe(true);

    const ciContent = fs.readFileSync(ciPath, 'utf8');
    expect(ciContent).toContain('push:');
    expect(ciContent).toContain('tags:');
    expect(ciContent).toContain('pull_request:');
    expect(ciContent).toContain('main');
    expect(ciContent).toContain('npm ci');
    expect(ciContent).toContain('npm run lint');
    expect(ciContent).toContain('npm run typecheck');
    expect(ciContent).toContain('npm test');
    expect(ciContent).toContain('npm run build');
    expect(ciContent).toContain('node-version: [22.x, 24.x]');
    expect(ciContent).toContain('dist/index.js');
  });

  it('defines a GitHub Actions release pipeline (.github/workflows/release.yml) on tag pushes', () => {
    const releasePath = path.join(repoRoot, '.github/workflows/release.yml');
    expect(fs.existsSync(releasePath)).toBe(true);

    const releaseContent = fs.readFileSync(releasePath, 'utf8');
    expect(releaseContent).toContain('push:');
    expect(releaseContent).toContain('tags:');
    expect(releaseContent).toContain("v*.*.*");
    expect(releaseContent).toContain('action-gh-release');
    expect(releaseContent).toContain('generate_release_notes: true');
  });

  it('defines vercel.json routing all requests to api/index.ts with maxDuration 60 and brand asset inclusion', () => {
    const vercelJsonPath = path.join(repoRoot, 'vercel.json');
    expect(fs.existsSync(vercelJsonPath)).toBe(true);

    const vercelConfig = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8')) as {
      functions?: Record<string, { maxDuration?: number; includeFiles?: string }>;
      rewrites?: Array<{ source?: string; destination?: string }>;
    };

    expect(vercelConfig.functions?.['api/index.ts']?.maxDuration).toBe(60);
    expect(vercelConfig.functions?.['api/index.ts']?.includeFiles).toContain(
      'docs/assets/logo/dist/**',
    );
    expect(vercelConfig.rewrites).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: '/(.*)',
          destination: '/api/index.ts',
        }),
      ]),
    );
  });

  it('exports a lazy-initialized serverless Express handler and factory from api/index.ts', async () => {
    const apiModule = await import('../api/index.js');

    expect(typeof apiModule.default).toBe('function');
    expect(typeof apiModule.createVercelApp).toBe('function');
    expect(typeof apiModule.createVercelHandler).toBe('function');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'actual-mcp-vercel-'));
    try {
      const handler = apiModule.createVercelHandler({
        PUBLIC_URL: 'https://actual-mcp.vercel.app',
        DATA_DIR: tmpDir,
        OAUTH_ADMIN_PASSWORD: 'test-admin-password',
        ACTUAL_SERVER_URL: 'https://actual.example.com',
        ACTUAL_PASSWORD: 'test-actual-password',
        ACTUAL_SYNC_ID: '00000000-0000-0000-0000-000000000000',
      });

      const response = await request(handler).get('/healthz');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        status: 'ok',
        targetBudget: {
          ready: false,
          lastSyncedAt: null,
        },
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('documents a Deploy with Vercel section with one-click Deploy Button, Upstash Redis integration, and Google Gemini redirect URIs in README.md', () => {
    const readmePath = path.join(repoRoot, 'README.md');
    const readme = fs.readFileSync(readmePath, 'utf8');

    expect(readme).toContain('## Deploy with Vercel');
    expect(readme).toContain('https://vercel.com/button');

    const deployUrlMatch = readme.match(/https:\/\/vercel\.com\/new\/clone\?[^\s)]+/);
    expect(deployUrlMatch).not.toBeNull();

    const deployUrl = new URL(deployUrlMatch![0]);
    expect(deployUrl.searchParams.get('repository-url')).toBe(
      'https://github.com/PedroLiu1999/actual-mcp',
    );

    const storesParam = deployUrl.searchParams.get('stores') ?? '';
    const stores = JSON.parse(storesParam) as Array<{
      type?: string;
      integrationSlug?: string;
      productSlug?: string;
      protocol?: string;
    }>;
    expect(stores).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'integration',
          integrationSlug: 'upstash',
          productSlug: 'upstash-kv',
          protocol: 'storage',
        }),
      ]),
    );

    const envList = (deployUrl.searchParams.get('env') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const requiredKey of [
      'ACTUAL_SERVER_URL',
      'ACTUAL_PASSWORD',
      'ACTUAL_SYNC_ID',
      'OAUTH_ADMIN_PASSWORD',
      'OAUTH_ALLOWED_REDIRECT_URIS',
    ]) {
      expect(envList).toContain(requiredKey);
    }
    expect(envList).not.toContain('ACTUAL_ENCRYPTION_PASSWORD');
    expect(readme).toContain('ACTUAL_ENCRYPTION_PASSWORD');

    expect(readme).toContain('https://oauth-redirect.googleusercontent.com/r/');
    expect(readme).toContain('https://oauth-redirect.googleusercontent.com/a/');
    expect(readme).toContain('https://vertexaisearch.cloud.google.com/oauth-redirect');
    expect(readme).toMatch(/publicly reachable HTTPS/i);
  });
});
