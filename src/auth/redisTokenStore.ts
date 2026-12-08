import { InvalidClientMetadataError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  MAX_REGISTERED_CLIENTS,
  type AuthorizationCodeRecord,
  type StoredAccessToken,
  type StoredRefreshToken,
  type TokenStore,
} from './tokenStore.js';

/**
 * Minimal Redis client contract compatible with `@upstash/redis` `Redis` and test doubles.
 */
export interface RedisClient {
  get<TData = unknown>(key: string): Promise<TData | null>;
  set<TData = unknown>(
    key: string,
    value: TData,
    opts?: { ex?: number; px?: number; nx?: boolean },
  ): Promise<'OK' | TData | null>;
  del(...keys: string[]): Promise<number>;
  getdel<TData = unknown>(key: string): Promise<TData | null>;
  incr(key: string): Promise<number>;
  decr(key: string): Promise<number>;
  pexpire(key: string, milliseconds: number): Promise<0 | 1>;
  pttl(key: string): Promise<number>;
  sadd<TData = string>(key: string, member: TData, ...members: TData[]): Promise<number>;
  scard(key: string): Promise<number>;
}

const ACCESS_PREFIX = 'oauth:access:';
const REFRESH_PREFIX = 'oauth:refresh:';
const CODE_PREFIX = 'oauth:code:';
const CLIENT_PREFIX = 'oauth:client:';
const CLIENTS_SET_KEY = 'oauth:clients';
const CLIENTS_COUNT_KEY = 'oauth:clients:count';

function parseRecord<T>(raw: unknown): T | undefined {
  if (raw === null || raw === undefined) {
    return undefined;
  }
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  }
  if (typeof raw === 'object') {
    return raw as T;
  }
  return undefined;
}

function isExpired(expiresAt: number): boolean {
  return expiresAt <= Math.floor(Date.now() / 1000);
}

/**
 * Upstash Redis-backed `TokenStore` for serverless deployments.
 */
export class RedisTokenStore implements TokenStore {
  private readonly redis: RedisClient;

  constructor(redis: RedisClient) {
    this.redis = redis;
  }

  private async getValidExpiringRecord<T extends { expiresAt: number }>(
    key: string,
  ): Promise<T | undefined> {
    const raw = await this.redis.get<T | string>(key);
    const record = parseRecord<T>(raw);
    if (!record) {
      return undefined;
    }
    if (isExpired(record.expiresAt)) {
      await this.redis.del(key);
      return undefined;
    }
    return record;
  }

  private async setExpiringRecord<T extends { expiresAt: number }>(
    key: string,
    record: T,
  ): Promise<void> {
    const ttlSeconds = record.expiresAt - Math.floor(Date.now() / 1000);
    if (ttlSeconds <= 0) {
      await this.redis.del(key);
      return;
    }
    await this.redis.set(key, record, { ex: ttlSeconds });
  }

  async getClientCount(): Promise<number> {
    return this.redis.scard(CLIENTS_SET_KEY);
  }

  async saveClient(client: OAuthClientInformationFull): Promise<void> {
    const clientKey = `${CLIENT_PREFIX}${client.client_id}`;
    const existing = await this.redis.get(clientKey);
    if (existing !== null) {
      throw new InvalidClientMetadataError('Cannot overwrite existing client registration');
    }

    const currentCount = await this.getClientCount();
    if (currentCount >= MAX_REGISTERED_CLIENTS) {
      throw new InvalidClientMetadataError('Client registration limit reached');
    }

    const reservedCount = await this.redis.incr(CLIENTS_COUNT_KEY);
    if (reservedCount > MAX_REGISTERED_CLIENTS) {
      await this.redis.decr(CLIENTS_COUNT_KEY);
      throw new InvalidClientMetadataError('Client registration limit reached');
    }

    const setResult = await this.redis.set(clientKey, client, { nx: true });
    if (setResult === null) {
      await this.redis.decr(CLIENTS_COUNT_KEY);
      throw new InvalidClientMetadataError('Cannot overwrite existing client registration');
    }

    await this.redis.sadd(CLIENTS_SET_KEY, client.client_id);
  }

  async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    const raw = await this.redis.get<OAuthClientInformationFull | string>(
      `${CLIENT_PREFIX}${clientId}`,
    );
    return parseRecord<OAuthClientInformationFull>(raw);
  }

  async saveTokens(access: StoredAccessToken, refresh?: StoredRefreshToken): Promise<void> {
    await this.setExpiringRecord(`${ACCESS_PREFIX}${access.token}`, access);
    if (refresh) {
      await this.setExpiringRecord(`${REFRESH_PREFIX}${refresh.token}`, refresh);
    }
  }

  async getAccessToken(token: string): Promise<StoredAccessToken | undefined> {
    return this.getValidExpiringRecord<StoredAccessToken>(`${ACCESS_PREFIX}${token}`);
  }

  async getRefreshToken(token: string): Promise<StoredRefreshToken | undefined> {
    return this.getValidExpiringRecord<StoredRefreshToken>(`${REFRESH_PREFIX}${token}`);
  }

  async revokeToken(clientId: string, token: string): Promise<void> {
    const accessKey = `${ACCESS_PREFIX}${token}`;
    const refreshKey = `${REFRESH_PREFIX}${token}`;
    const [access, refresh] = await Promise.all([
      this.getAccessToken(token),
      this.getRefreshToken(token),
    ]);

    const keysToDelete: string[] = [];
    if (access && access.clientId === clientId) {
      keysToDelete.push(accessKey);
    }
    if (refresh && refresh.clientId === clientId) {
      keysToDelete.push(refreshKey);
    }
    if (keysToDelete.length > 0) {
      await this.redis.del(...keysToDelete);
    }
  }

  async saveAuthorizationCode(record: AuthorizationCodeRecord): Promise<void> {
    await this.setExpiringRecord(`${CODE_PREFIX}${record.code}`, record);
  }

  async getAuthorizationCode(code: string): Promise<AuthorizationCodeRecord | undefined> {
    return this.getValidExpiringRecord<AuthorizationCodeRecord>(`${CODE_PREFIX}${code}`);
  }

  async consumeAuthorizationCode(code: string): Promise<AuthorizationCodeRecord | undefined> {
    const raw = await this.redis.getdel<AuthorizationCodeRecord | string>(`${CODE_PREFIX}${code}`);
    const record = parseRecord<AuthorizationCodeRecord>(raw);
    if (!record || isExpired(record.expiresAt)) {
      return undefined;
    }
    return record;
  }
}
