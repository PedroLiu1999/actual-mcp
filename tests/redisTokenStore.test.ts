import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { Redis } from '@upstash/redis';
import express from 'express';
import { rateLimit, type Options } from 'express-rate-limit';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { EmbeddedOAuthProvider } from '../src/auth/provider.js';
import { RedisRateLimitStore } from '../src/auth/rateLimitStore.js';
import { RedisTokenStore, type RedisClient } from '../src/auth/redisTokenStore.js';
import {
  FileTokenStore,
  MAX_REGISTERED_CLIENTS,
  type AuthorizationCodeRecord,
  type StoredAccessToken,
  type StoredRefreshToken,
  type TokenStore,
} from '../src/auth/tokenStore.js';
import { FakeRedisClient } from './helpers/fakeRedis.js';

function makeClient(id: string): OAuthClientInformationFull {
  return {
    client_id: id,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    redirect_uris: ['http://127.0.0.1:3000/callback'],
    token_endpoint_auth_method: 'none',
  };
}

function runTokenStoreContractTests(
  name: string,
  createStore: () => { store: TokenStore; advanceTimeMs?: (ms: number) => void; cleanup?: () => void },
) {
  describe(`${name} — TokenStore contract`, () => {
    let cleanupFn: (() => void) | undefined;

    afterEach(() => {
      cleanupFn?.();
      cleanupFn = undefined;
    });

    it('saves and retrieves registered clients, prevents overwrites, and enforces MAX_REGISTERED_CLIENTS', async () => {
      const ctx = createStore();
      cleanupFn = ctx.cleanup;
      const { store } = ctx;

      expect(await store.getClientCount()).toBe(0);
      expect(await store.getClient('missing')).toBeUndefined();

      const c1 = makeClient('client-1');
      await store.saveClient(c1);
      expect(await store.getClientCount()).toBe(1);
      expect(await store.getClient('client-1')).toEqual(c1);

      await expect(store.saveClient(c1)).rejects.toThrow(/overwrite/i);

      for (let i = 2; i <= MAX_REGISTERED_CLIENTS; i++) {
        await store.saveClient(makeClient(`client-${i}`));
      }
      expect(await store.getClientCount()).toBe(MAX_REGISTERED_CLIENTS);

      await expect(store.saveClient(makeClient('client-overflow'))).rejects.toThrow(/limit/i);
    });

    it('saves, retrieves, and revokes access and refresh tokens scoped by clientId', async () => {
      const ctx = createStore();
      cleanupFn = ctx.cleanup;
      const { store } = ctx;

      const now = Math.floor(Date.now() / 1000);
      const access: StoredAccessToken = {
        token: 'access-1',
        clientId: 'client-a',
        scopes: ['mcp:tools'],
        expiresAt: now + 3600,
        resource: 'https://example.com/mcp',
      };
      const refresh: StoredRefreshToken = {
        token: 'refresh-1',
        clientId: 'client-a',
        scopes: ['mcp:tools'],
        expiresAt: now + 86400,
        resource: 'https://example.com/mcp',
      };

      await store.saveTokens(access, refresh);
      expect(await store.getAccessToken('access-1')).toEqual(access);
      expect(await store.getRefreshToken('refresh-1')).toEqual(refresh);

      // Revoking with wrong clientId is a no-op
      await store.revokeToken('client-other', 'access-1');
      expect(await store.getAccessToken('access-1')).toEqual(access);

      // Revoking with matching clientId deletes token
      await store.revokeToken('client-a', 'access-1');
      expect(await store.getAccessToken('access-1')).toBeUndefined();
      expect(await store.getRefreshToken('refresh-1')).toEqual(refresh);

      await store.revokeToken('client-a', 'refresh-1');
      expect(await store.getRefreshToken('refresh-1')).toBeUndefined();
    });

    it('saves, retrieves, and atomically consumes authorization codes once', async () => {
      const ctx = createStore();
      cleanupFn = ctx.cleanup;
      const { store } = ctx;

      const now = Math.floor(Date.now() / 1000);
      const record: AuthorizationCodeRecord = {
        code: 'code-123',
        clientId: 'client-a',
        codeChallenge: 'challenge-xyz',
        redirectUri: 'http://127.0.0.1:3000/callback',
        scopes: ['mcp:tools'],
        resource: 'https://example.com/mcp',
        expiresAt: now + 600,
      };

      await store.saveAuthorizationCode(record);
      expect(await store.getAuthorizationCode('code-123')).toEqual(record);

      const consumed = await store.consumeAuthorizationCode('code-123');
      expect(consumed).toEqual(record);

      // Second consume and get return undefined (single-use)
      expect(await store.getAuthorizationCode('code-123')).toBeUndefined();
      expect(await store.consumeAuthorizationCode('code-123')).toBeUndefined();
    });

    it('expires access tokens and authorization codes once past expiresAt', async () => {
      const ctx = createStore();
      cleanupFn = ctx.cleanup;
      const { store } = ctx;

      const past = Math.floor(Date.now() / 1000) - 10;
      await store.saveTokens({
        token: 'expired-access',
        clientId: 'client-a',
        scopes: ['mcp:tools'],
        expiresAt: past,
      });
      await store.saveAuthorizationCode({
        code: 'expired-code',
        clientId: 'client-a',
        codeChallenge: 'challenge',
        redirectUri: 'http://127.0.0.1:3000/callback',
        scopes: ['mcp:tools'],
        expiresAt: past,
      });

      expect(await store.getAccessToken('expired-access')).toBeUndefined();
      expect(await store.getAuthorizationCode('expired-code')).toBeUndefined();
      expect(await store.consumeAuthorizationCode('expired-code')).toBeUndefined();
    });
  });
}

runTokenStoreContractTests('RedisTokenStore', () => {
  let currentTimeMs = Date.now();
  const fakeRedis = new FakeRedisClient(() => currentTimeMs);
  return {
    store: new RedisTokenStore(fakeRedis),
    advanceTimeMs: (ms: number) => {
      currentTimeMs += ms;
    },
  };
});

runTokenStoreContractTests('FileTokenStore', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'actual-mcp-filestore-'));
  return {
    store: new FileTokenStore(dir),
    cleanup: () => {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
});

describe('RedisTokenStore — Upstash Redis type compatibility & TTL expiration', () => {
  it('accepts an @upstash/redis Redis instance as RedisClient', () => {
    const upstash = new Redis({ url: 'https://example.upstash.io', token: 'test-token' });
    const client: RedisClient = upstash;
    const store = new RedisTokenStore(client);
    expect(store).toBeInstanceOf(RedisTokenStore);
  });

  it('persists across separate RedisTokenStore instances sharing one Redis backend and expires via TTL', async () => {
    let nowMs = 1_700_000_000_000;
    const fakeRedis = new FakeRedisClient(() => nowMs);
    const storeA = new RedisTokenStore(fakeRedis);
    const storeB = new RedisTokenStore(fakeRedis);

    await storeA.saveClient(makeClient('shared-client'));
    expect(await storeB.getClient('shared-client')).toBeDefined();

    const nowSeconds = Math.floor(Date.now() / 1000);
    await storeA.saveAuthorizationCode({
      code: 'cross-instance-code',
      clientId: 'shared-client',
      codeChallenge: 'chal',
      redirectUri: 'http://127.0.0.1:3000/callback',
      scopes: ['mcp:tools'],
      expiresAt: nowSeconds + 60,
    });

    const consumed = await storeB.consumeAuthorizationCode('cross-instance-code');
    expect(consumed?.code).toBe('cross-instance-code');
    expect(await storeA.consumeAuthorizationCode('cross-instance-code')).toBeUndefined();

    await storeA.saveTokens({
      token: 'ttl-token',
      clientId: 'shared-client',
      scopes: ['mcp:tools'],
      expiresAt: nowSeconds + 30,
    });
    expect(await storeB.getAccessToken('ttl-token')).toBeDefined();

    // Advance fake Redis clock past TTL
    nowMs += 60_000;
    expect(await fakeRedis.get('oauth:access:ttl-token')).toBeNull();
  });

  it('enforces the 20-client DCR cap under concurrent saveClient calls across instances', async () => {
    const fakeRedis = new FakeRedisClient();
    const storeA = new RedisTokenStore(fakeRedis);
    const storeB = new RedisTokenStore(fakeRedis);

    for (let i = 0; i < 19; i++) {
      await storeA.saveClient(makeClient(`client-${i}`));
    }

    const results = await Promise.allSettled([
      storeA.saveClient(makeClient('concurrent-client-a')),
      storeB.saveClient(makeClient('concurrent-client-b')),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(await storeA.getClientCount()).toBe(20);
  });
});

describe('RedisRateLimitStore — distributed rate limiting across instances', () => {
  it('implements express-rate-limit Store interface with localKeys=false and unique prefix', async () => {
    let nowMs = 1_700_000_000_000;
    const fakeRedis = new FakeRedisClient(() => nowMs);
    const storeA = new RedisRateLimitStore({ redis: fakeRedis, prefix: 'rl:test:' });
    const storeB = new RedisRateLimitStore({ redis: fakeRedis, prefix: 'rl:test:' });

    expect(storeA.localKeys).toBe(false);
    expect(storeA.prefix).toBe('rl:test:');

    storeA.init({ windowMs: 60_000 } as Options);
    storeB.init({ windowMs: 60_000 } as Options);

    const r1 = await storeA.increment('1.2.3.4');
    expect(r1.totalHits).toBe(1);
    expect(r1.resetTime).toBeInstanceOf(Date);

    const r2 = await storeB.increment('1.2.3.4');
    expect(r2.totalHits).toBe(2);

    await storeA.decrement('1.2.3.4');
    const r3 = await storeB.increment('1.2.3.4');
    expect(r3.totalHits).toBe(2);

    await storeA.resetKey('1.2.3.4');
    const r4 = await storeB.increment('1.2.3.4');
    expect(r4.totalHits).toBe(1);

    // Window expires
    nowMs += 60_000;
    const r5 = await storeA.increment('1.2.3.4');
    expect(r5.totalHits).toBe(1);
  });

  it('enforces shared rate limits across two Express apps using express-rate-limit', async () => {
    const fakeRedis = new FakeRedisClient();

    const makeApp = () => {
      const app = express();
      app.use(
        '/limited',
        rateLimit({
          windowMs: 60_000,
          max: 2,
          standardHeaders: true,
          legacyHeaders: false,
          store: new RedisRateLimitStore({ redis: fakeRedis, prefix: 'rl:shared:' }),
        }),
      );
      app.post('/limited', (_req, res) => {
        res.status(200).json({ ok: true });
      });
      return app;
    };

    const appA = makeApp();
    const appB = makeApp();

    expect((await request(appA).post('/limited')).status).toBe(200);
    expect((await request(appB).post('/limited')).status).toBe(200);
    const blocked = await request(appA).post('/limited');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['ratelimit-limit']).toBe('2');
    expect(blocked.headers['ratelimit-remaining']).toBe('0');
  });
});

describe('EmbeddedOAuthProvider — cross-instance RedisTokenStore integration', () => {
  const testConfig = {
    ACTUAL_SERVER_URL: 'https://actual.example.com',
    ACTUAL_PASSWORD: 'secret',
    ACTUAL_SYNC_ID: 'sync-id',
    OAUTH_ADMIN_PASSWORD: 'admin-password',
    PUBLIC_URL: 'https://mcp.example.com',
    DATA_DIR: '/tmp',
    PORT: 3000,
    OAUTH_ALLOWED_REDIRECT_URIS: [
      'http://127.0.0.1/callback',
      'https://oauth-redirect.googleusercontent.com/r/',
    ],
    ACTUAL_REQUEST_TIMEOUT_MS: 30000,
    IS_VERCEL: false,
  };

  it('registers client, authorizes, exchanges code, refreshes, and revokes across two provider instances', async () => {
    const fakeRedis = new FakeRedisClient();
    const providerA = new EmbeddedOAuthProvider(testConfig as never, new RedisTokenStore(fakeRedis));
    const providerB = new EmbeddedOAuthProvider(testConfig as never, new RedisTokenStore(fakeRedis));

    const registered = await providerA.clientsStore.registerClient!({
      client_name: 'Cross-Instance Client',
      redirect_uris: ['https://oauth-redirect.googleusercontent.com/r/project-1'],
      token_endpoint_auth_method: 'none',
    });

    // Instance B can resolve the registered client
    const resolvedOnB = await providerB.clientsStore.getClient(registered.client_id);
    expect(resolvedOnB?.client_id).toBe(registered.client_id);
    expect(resolvedOnB?.redirect_uris).toEqual([
      'https://oauth-redirect.googleusercontent.com/r/project-1',
    ]);

    // Instance A issues an authorization code via authorize()
    let redirectLocation = '';
    const fakeRes = {
      req: {
        method: 'POST',
        body: { password: 'admin-password' },
      },
      redirect: (_status: number, location: string) => {
        redirectLocation = location;
      },
      status: () => fakeRes,
      type: () => fakeRes,
      send: () => fakeRes,
    };

    await providerA.authorize(
      registered,
      {
        redirectUri: 'https://oauth-redirect.googleusercontent.com/r/project-1',
        codeChallenge: 'test-challenge',
        state: 'state-1',
        scopes: ['mcp:tools'],
      },
      fakeRes as never,
    );

    const code = new URL(redirectLocation).searchParams.get('code');
    expect(code).toBeTruthy();

    // Instance B validates challenge and exchanges the code once
    expect(await providerB.challengeForAuthorizationCode(resolvedOnB!, code!)).toBe(
      'test-challenge',
    );
    const tokens = await providerB.exchangeAuthorizationCode(
      resolvedOnB!,
      code!,
      undefined,
      'https://oauth-redirect.googleusercontent.com/r/project-1',
    );
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.refresh_token).toBeTruthy();

    // Replay on Instance A fails
    await expect(providerA.exchangeAuthorizationCode(registered, code!)).rejects.toThrow(
      /Invalid or expired authorization code/,
    );

    // Verify & refresh on Instance A
    const authInfo = await providerA.verifyAccessToken(tokens.access_token);
    expect(authInfo.clientId).toBe(registered.client_id);

    const refreshed = await providerA.exchangeRefreshToken(registered, tokens.refresh_token!);
    expect(refreshed.access_token).toBeTruthy();
    expect(refreshed.refresh_token).toBe(tokens.refresh_token);

    // Revoke on Instance B, verify rejected on Instance A
    await providerB.revokeToken(resolvedOnB!, { token: refreshed.access_token });
    await expect(providerA.verifyAccessToken(refreshed.access_token)).rejects.toThrow(
      /Invalid or expired access token/,
    );
  });

  it('supports on-the-fly public client redirect URI validation across instances', async () => {
    const fakeRedis = new FakeRedisClient();
    const providerA = new EmbeddedOAuthProvider(testConfig as never, new RedisTokenStore(fakeRedis));
    const providerB = new EmbeddedOAuthProvider(testConfig as never, new RedisTokenStore(fakeRedis));

    const dynamicRedirect = 'https://oauth-redirect.googleusercontent.com/r/on-the-fly';
    providerA.recordCandidateRedirectUri(dynamicRedirect);
    const clientOnA = await providerA.clientsStore.getClient('public-client');
    expect(clientOnA?.redirect_uris).toContain(dynamicRedirect);

    let redirectLocation = '';
    const fakeRes = {
      req: { method: 'POST', body: { password: 'admin-password' } },
      redirect: (_status: number, location: string) => {
        redirectLocation = location;
      },
      status: () => fakeRes,
      type: () => fakeRes,
      send: () => fakeRes,
    };

    await providerA.authorize(
      clientOnA!,
      {
        redirectUri: dynamicRedirect,
        codeChallenge: 'chal-2',
        scopes: ['mcp:tools'],
      },
      fakeRes as never,
    );

    const code = new URL(redirectLocation).searchParams.get('code')!;
    const clientOnB = await providerB.clientsStore.getClient('public-client');
    expect(clientOnB).toBeDefined();

    const tokens = await providerB.exchangeAuthorizationCode(
      clientOnB!,
      code,
      undefined,
      dynamicRedirect,
    );
    expect(tokens.access_token).toBeTruthy();
  });
});
