import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { InvalidClientMetadataError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';

export interface StoredToken {
  token: string;
  clientId: string;
  scopes: string[];
  expiresAt: number;
  resource?: string;
}

export type StoredAccessToken = StoredToken;
export type StoredRefreshToken = StoredToken;

export interface AuthorizationCodeRecord {
  code: string;
  clientId: string;
  codeChallenge: string;
  redirectUri: string;
  scopes: string[];
  resource?: string;
  expiresAt: number;
}

export interface TokenStore {
  getClientCount(): Promise<number>;
  saveClient(client: OAuthClientInformationFull): Promise<void>;
  getClient(clientId: string): Promise<OAuthClientInformationFull | undefined>;
  saveTokens(access: StoredAccessToken, refresh?: StoredRefreshToken): Promise<void>;
  getAccessToken(token: string): Promise<StoredAccessToken | undefined>;
  getRefreshToken(token: string): Promise<StoredRefreshToken | undefined>;
  revokeToken(clientId: string, token: string): Promise<void>;
  saveAuthorizationCode(record: AuthorizationCodeRecord): Promise<void>;
  getAuthorizationCode(code: string): Promise<AuthorizationCodeRecord | undefined>;
  consumeAuthorizationCode(code: string): Promise<AuthorizationCodeRecord | undefined>;
}

interface TokenStoreData {
  accessTokens: StoredAccessToken[];
  refreshTokens: StoredRefreshToken[];
  clients?: OAuthClientInformationFull[];
  authorizationCodes?: AuthorizationCodeRecord[];
}

export const ACCESS_TOKEN_TTL_SECONDS = 3600;
export const REFRESH_TOKEN_TTL_SECONDS = 365 * 24 * 60 * 60;
export const MAX_REGISTERED_CLIENTS = 20;

function hydrateTokens(
  items: unknown,
  target: Map<string, StoredToken>,
  nowSeconds: number,
): void {
  if (!Array.isArray(items)) {
    return;
  }

  for (const item of items) {
    if (
      item &&
      typeof item === 'object' &&
      typeof item.token === 'string' &&
      typeof item.clientId === 'string' &&
      typeof item.expiresAt === 'number' &&
      item.expiresAt > nowSeconds
    ) {
      target.set(item.token, {
        token: item.token,
        clientId: item.clientId,
        scopes: Array.isArray(item.scopes) ? item.scopes : ['mcp:tools'],
        expiresAt: item.expiresAt,
        resource: typeof item.resource === 'string' ? item.resource : undefined,
      });
    }
  }
}

function hydrateAuthorizationCodes(
  items: unknown,
  target: Map<string, AuthorizationCodeRecord>,
  nowSeconds: number,
): void {
  if (!Array.isArray(items)) {
    return;
  }

  for (const item of items) {
    if (
      item &&
      typeof item === 'object' &&
      typeof item.code === 'string' &&
      typeof item.clientId === 'string' &&
      typeof item.codeChallenge === 'string' &&
      typeof item.redirectUri === 'string' &&
      typeof item.expiresAt === 'number' &&
      item.expiresAt > nowSeconds
    ) {
      target.set(item.code, {
        code: item.code,
        clientId: item.clientId,
        codeChallenge: item.codeChallenge,
        redirectUri: item.redirectUri,
        scopes: Array.isArray(item.scopes) ? item.scopes : ['mcp:tools'],
        resource: typeof item.resource === 'string' ? item.resource : undefined,
        expiresAt: item.expiresAt,
      });
    }
  }
}

function evictExpiredRecords<T extends { expiresAt: number }>(
  store: Map<string, T>,
  nowSeconds: number,
): void {
  for (const [key, val] of store.entries()) {
    if (val.expiresAt <= nowSeconds) {
      store.delete(key);
    }
  }
}

function getValidRecord<T extends { expiresAt: number }>(
  store: Map<string, T>,
  key: string,
): T | undefined {
  const record = store.get(key);
  if (!record) {
    return undefined;
  }
  if (record.expiresAt <= Math.floor(Date.now() / 1000)) {
    store.delete(key);
    return undefined;
  }
  return record;
}

export class FileTokenStore implements TokenStore {
  private readonly filePath: string;
  private readonly dataDir: string;
  private readonly accessTokens = new Map<string, StoredAccessToken>();
  private readonly refreshTokens = new Map<string, StoredRefreshToken>();
  private readonly clients = new Map<string, OAuthClientInformationFull>();
  private readonly authorizationCodes = new Map<string, AuthorizationCodeRecord>();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, 'oauth-tokens.json');
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!fs.existsSync(this.filePath)) {
      return;
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<TokenStoreData>;
      const nowSeconds = Math.floor(Date.now() / 1000);

      hydrateTokens(parsed.accessTokens, this.accessTokens, nowSeconds);
      hydrateTokens(parsed.refreshTokens, this.refreshTokens, nowSeconds);
      hydrateAuthorizationCodes(parsed.authorizationCodes, this.authorizationCodes, nowSeconds);

      if (Array.isArray(parsed.clients)) {
        for (const client of parsed.clients) {
          if (client && typeof client.client_id === 'string') {
            this.clients.set(client.client_id, client);
          }
        }
      }
    } catch {
      // Ignore corrupt or empty state file and start fresh
    }
  }

  private persistToDisk(): void {
    const nowSeconds = Math.floor(Date.now() / 1000);
    evictExpiredRecords(this.accessTokens, nowSeconds);
    evictExpiredRecords(this.refreshTokens, nowSeconds);
    evictExpiredRecords(this.authorizationCodes, nowSeconds);

    fs.mkdirSync(this.dataDir, { recursive: true });
    const payload: TokenStoreData = {
      accessTokens: Array.from(this.accessTokens.values()),
      refreshTokens: Array.from(this.refreshTokens.values()),
      clients: Array.from(this.clients.values()),
      authorizationCodes: Array.from(this.authorizationCodes.values()),
    };

    const tempPath = `${this.filePath}.${randomUUID()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tempPath, this.filePath);
  }

  async getClientCount(): Promise<number> {
    return this.clients.size;
  }

  async saveClient(client: OAuthClientInformationFull): Promise<void> {
    if (this.clients.has(client.client_id)) {
      throw new InvalidClientMetadataError('Cannot overwrite existing client registration');
    }
    if (this.clients.size >= MAX_REGISTERED_CLIENTS) {
      throw new InvalidClientMetadataError('Client registration limit reached');
    }
    this.clients.set(client.client_id, client);
    this.persistToDisk();
  }

  async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    return this.clients.get(clientId);
  }

  async saveTokens(access: StoredAccessToken, refresh?: StoredRefreshToken): Promise<void> {
    this.accessTokens.set(access.token, access);
    if (refresh) {
      this.refreshTokens.set(refresh.token, refresh);
    }
    this.persistToDisk();
  }

  async getAccessToken(token: string): Promise<StoredAccessToken | undefined> {
    return getValidRecord(this.accessTokens, token);
  }

  async getRefreshToken(token: string): Promise<StoredRefreshToken | undefined> {
    return getValidRecord(this.refreshTokens, token);
  }

  async revokeToken(clientId: string, token: string): Promise<void> {
    let changed = false;
    const access = this.accessTokens.get(token);
    if (access && access.clientId === clientId) {
      this.accessTokens.delete(token);
      changed = true;
    }
    const refresh = this.refreshTokens.get(token);
    if (refresh && refresh.clientId === clientId) {
      this.refreshTokens.delete(token);
      changed = true;
    }
    if (changed) {
      this.persistToDisk();
    }
  }

  async saveAuthorizationCode(record: AuthorizationCodeRecord): Promise<void> {
    this.authorizationCodes.set(record.code, record);
    this.persistToDisk();
  }

  async getAuthorizationCode(code: string): Promise<AuthorizationCodeRecord | undefined> {
    return getValidRecord(this.authorizationCodes, code);
  }

  async consumeAuthorizationCode(code: string): Promise<AuthorizationCodeRecord | undefined> {
    const record = this.authorizationCodes.get(code);
    if (!record) {
      return undefined;
    }
    this.authorizationCodes.delete(code);
    this.persistToDisk();
    if (record.expiresAt <= Math.floor(Date.now() / 1000)) {
      return undefined;
    }
    return record;
  }
}
