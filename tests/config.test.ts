import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const validEnv = {
  PUBLIC_URL: 'https://mcp.example.com',
  PORT: '3000',
  DATA_DIR: '/tmp/actual-mcp-data',
  OAUTH_ADMIN_PASSWORD: 'admin-consent-passphrase',
  ACTUAL_SERVER_URL: 'http://host.docker.internal:5006',
  ACTUAL_PASSWORD: 'actual-server-password',
  ACTUAL_SYNC_ID: '11111111-2222-3333-4444-555555555555',
};

describe('loadConfig', () => {
  it('parses valid required environment variables and applies defaults for optional fields', () => {
    const config = loadConfig(validEnv);

    expect(config).toEqual({
      PUBLIC_URL: 'https://mcp.example.com',
      PORT: 3000,
      DATA_DIR: '/tmp/actual-mcp-data',
      OAUTH_ADMIN_PASSWORD: 'admin-consent-passphrase',
      OAUTH_ALLOWED_REDIRECT_URIS: [
        'http://localhost',
        'http://127.0.0.1',
      ],
      ACTUAL_SERVER_URL: 'http://host.docker.internal:5006',
      ACTUAL_PASSWORD: 'actual-server-password',
      ACTUAL_SYNC_ID: '11111111-2222-3333-4444-555555555555',
      ACTUAL_ENCRYPTION_PASSWORD: undefined,
      SYNC_TTL_SECONDS: 30,
      IS_VERCEL: false,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
      VERCEL_URL: undefined,
    });
  });

  it('parses optional ACTUAL_ENCRYPTION_PASSWORD, SYNC_TTL_SECONDS, and OAUTH_ALLOWED_REDIRECT_URIS', () => {
    const config = loadConfig({
      ...validEnv,
      ACTUAL_ENCRYPTION_PASSWORD: 'e2e-password',
      SYNC_TTL_SECONDS: '60',
      OAUTH_ALLOWED_REDIRECT_URIS: 'https://cb1.example.com/oauth, https://cb2.example.com/oauth',
    });

    expect(config.ACTUAL_ENCRYPTION_PASSWORD).toBe('e2e-password');
    expect(config.SYNC_TTL_SECONDS).toBe(60);
    expect(config.OAUTH_ALLOWED_REDIRECT_URIS).toEqual([
      'https://cb1.example.com/oauth',
      'https://cb2.example.com/oauth',
    ]);
  });

  it('rejects non-HTTPS remote redirect URIs in OAUTH_ALLOWED_REDIRECT_URIS', () => {
    expect(() =>
      loadConfig({
        ...validEnv,
        OAUTH_ALLOWED_REDIRECT_URIS: 'http://example.com/oauth',
      }),
    ).toThrow(/Invalid startup configuration.*OAUTH_ALLOWED_REDIRECT_URIS/s);
  });

  it('fails fast with a descriptive error when required environment variables are missing or invalid', () => {
    expect(() =>
      loadConfig({
        ...validEnv,
        PUBLIC_URL: 'not-a-valid-url',
        ACTUAL_SYNC_ID: '',
      }),
    ).toThrow(/Invalid startup configuration.*PUBLIC_URL.*ACTUAL_SYNC_ID/s);
  });

  describe('Upstash Redis configuration', () => {
    it('accepts optional UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN outside Vercel', () => {
      const config = loadConfig({
        ...validEnv,
        UPSTASH_REDIS_REST_URL: 'https://example-redis.upstash.io/',
        UPSTASH_REDIS_REST_TOKEN: 'upstash-secret-token',
      });

      expect(config.UPSTASH_REDIS_REST_URL).toBe('https://example-redis.upstash.io');
      expect(config.UPSTASH_REDIS_REST_TOKEN).toBe('upstash-secret-token');
    });

    it('treats empty Upstash Redis env vars as unset outside Vercel', () => {
      const config = loadConfig({
        ...validEnv,
        UPSTASH_REDIS_REST_URL: '   ',
        UPSTASH_REDIS_REST_TOKEN: '',
      });

      expect(config.UPSTASH_REDIS_REST_URL).toBeUndefined();
      expect(config.UPSTASH_REDIS_REST_TOKEN).toBeUndefined();
    });

    it('requires both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN if either is set', () => {
      expect(() =>
        loadConfig({
          ...validEnv,
          UPSTASH_REDIS_REST_URL: 'https://example-redis.upstash.io',
        }),
      ).toThrow(/Invalid startup configuration.*UPSTASH_REDIS_REST_TOKEN/s);

      expect(() =>
        loadConfig({
          ...validEnv,
          UPSTASH_REDIS_REST_TOKEN: 'upstash-secret-token',
        }),
      ).toThrow(/Invalid startup configuration.*UPSTASH_REDIS_REST_URL/s);
    });

    it('rejects invalid UPSTASH_REDIS_REST_URL', () => {
      expect(() =>
        loadConfig({
          ...validEnv,
          UPSTASH_REDIS_REST_URL: 'not-a-url',
          UPSTASH_REDIS_REST_TOKEN: 'upstash-secret-token',
        }),
      ).toThrow(/Invalid startup configuration.*UPSTASH_REDIS_REST_URL/s);
    });
  });

  describe('Vercel environment handling', () => {
    const validVercelEnv = {
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      VERCEL_URL: 'actual-mcp-git-feat.vercel.app',
      UPSTASH_REDIS_REST_URL: 'https://example-redis.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'upstash-secret-token',
      OAUTH_ADMIN_PASSWORD: 'admin-consent-passphrase',
      ACTUAL_SERVER_URL: 'https://actual.example.com',
      ACTUAL_PASSWORD: 'actual-server-password',
      ACTUAL_SYNC_ID: '11111111-2222-3333-4444-555555555555',
    };

    it('detects IS_VERCEL when VERCEL is "1" or "true"', () => {
      expect(loadConfig(validVercelEnv).IS_VERCEL).toBe(true);
      expect(loadConfig({ ...validVercelEnv, VERCEL: 'true' }).IS_VERCEL).toBe(true);
      expect(loadConfig({ ...validEnv, VERCEL: '0' }).IS_VERCEL).toBe(false);
      expect(loadConfig({ ...validEnv, VERCEL: 'false' }).IS_VERCEL).toBe(false);
    });

    it('fails fast on Vercel when Upstash Redis credentials are missing', () => {
      const { UPSTASH_REDIS_REST_URL: _u, UPSTASH_REDIS_REST_TOKEN: _t, ...withoutRedis } =
        validVercelEnv;

      expect(() => loadConfig(withoutRedis)).toThrow(
        /Invalid startup configuration.*(?:vercel install upstash|Vercel Marketplace)/is,
      );

      expect(() =>
        loadConfig({
          ...withoutRedis,
          UPSTASH_REDIS_REST_URL: 'https://example-redis.upstash.io',
        }),
      ).toThrow(/Invalid startup configuration.*(?:vercel install upstash|Vercel Marketplace)/is);
    });

    it('defaults DATA_DIR to /tmp on Vercel when unset or empty, and honors explicit DATA_DIR', () => {
      expect(loadConfig(validVercelEnv).DATA_DIR).toBe('/tmp');
      expect(loadConfig({ ...validVercelEnv, DATA_DIR: '   ' }).DATA_DIR).toBe('/tmp');
      expect(loadConfig({ ...validVercelEnv, DATA_DIR: '/custom/data' }).DATA_DIR).toBe(
        '/custom/data',
      );
    });

    it('derives PUBLIC_URL from VERCEL_PROJECT_PRODUCTION_URL in production with VERCEL_URL fallback', () => {
      const prodConfig = loadConfig({
        ...validVercelEnv,
        VERCEL_ENV: 'production',
        VERCEL_PROJECT_PRODUCTION_URL: 'actual-mcp.vercel.app/',
        VERCEL_URL: 'actual-mcp-deploy123.vercel.app',
      });
      expect(prodConfig.PUBLIC_URL).toBe('https://actual-mcp.vercel.app');
      expect(prodConfig.VERCEL_URL).toBe('actual-mcp-deploy123.vercel.app');

      const fallbackConfig = loadConfig({
        ...validVercelEnv,
        VERCEL_ENV: 'production',
        VERCEL_URL: 'actual-mcp-deploy123.vercel.app',
      });
      expect(fallbackConfig.PUBLIC_URL).toBe('https://actual-mcp-deploy123.vercel.app');
    });

    it('derives PUBLIC_URL from VERCEL_URL in preview and other environments', () => {
      const previewConfig = loadConfig({
        ...validVercelEnv,
        VERCEL_ENV: 'preview',
        VERCEL_URL: 'https://actual-mcp-git-feat.vercel.app/',
      });
      expect(previewConfig.PUBLIC_URL).toBe('https://actual-mcp-git-feat.vercel.app');
      expect(previewConfig.VERCEL_URL).toBe('actual-mcp-git-feat.vercel.app');
    });

    it('honors explicit PUBLIC_URL over derived Vercel URLs', () => {
      const customDomainConfig = loadConfig({
        ...validVercelEnv,
        VERCEL_ENV: 'production',
        VERCEL_PROJECT_PRODUCTION_URL: 'actual-mcp.vercel.app',
        VERCEL_URL: 'actual-mcp-deploy123.vercel.app',
        PUBLIC_URL: 'https://budget.example.com/',
      });

      expect(customDomainConfig.PUBLIC_URL).toBe('https://budget.example.com');
      expect(customDomainConfig.VERCEL_URL).toBe('actual-mcp-deploy123.vercel.app');
    });

    it('fails fast on Vercel when PUBLIC_URL and Vercel URL vars are all missing', () => {
      const { VERCEL_URL: _v, ...withoutUrls } = validVercelEnv;
      expect(() => loadConfig(withoutUrls)).toThrow(/Invalid startup configuration.*PUBLIC_URL/s);
    });

    it('accepts KV_REST_API_URL and KV_REST_API_TOKEN fallback on Vercel and prefers UPSTASH_REDIS_REST_* when both are set', () => {
      const {
        UPSTASH_REDIS_REST_URL: _u,
        UPSTASH_REDIS_REST_TOKEN: _t,
        ...withoutUpstash
      } = validVercelEnv;

      const kvConfig = loadConfig({
        ...withoutUpstash,
        KV_REST_API_URL: 'https://kv-fallback.upstash.io/',
        KV_REST_API_TOKEN: 'kv-fallback-token',
      });
      expect(kvConfig.UPSTASH_REDIS_REST_URL).toBe('https://kv-fallback.upstash.io');
      expect(kvConfig.UPSTASH_REDIS_REST_TOKEN).toBe('kv-fallback-token');

      const preferredConfig = loadConfig({
        ...validVercelEnv,
        KV_REST_API_URL: 'https://kv-fallback.upstash.io',
        KV_REST_API_TOKEN: 'kv-fallback-token',
      });
      expect(preferredConfig.UPSTASH_REDIS_REST_URL).toBe(validVercelEnv.UPSTASH_REDIS_REST_URL);
      expect(preferredConfig.UPSTASH_REDIS_REST_TOKEN).toBe(validVercelEnv.UPSTASH_REDIS_REST_TOKEN);
    });
  });
});
