import type { RedisClient } from '../../src/auth/redisTokenStore.js';

interface StoredEntry {
  value: unknown;
  expiresAtMs?: number;
}

export class FakeRedisClient implements RedisClient {
  private readonly store = new Map<string, StoredEntry>();
  private readonly sets = new Map<string, Set<string>>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  private getEntry(key: string): StoredEntry | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAtMs !== undefined && this.now() >= entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  async get<TData = unknown>(key: string): Promise<TData | null> {
    const entry = this.getEntry(key);
    if (!entry) {
      return null;
    }
    return structuredClone(entry.value) as TData;
  }

  async set<TData = unknown>(
    key: string,
    value: TData,
    opts?: { ex?: number; px?: number; nx?: boolean },
  ): Promise<'OK' | TData | null> {
    const existing = this.getEntry(key);
    if (opts?.nx && existing !== undefined) {
      return null;
    }

    let expiresAtMs: number | undefined;
    if (opts?.px !== undefined) {
      expiresAtMs = this.now() + opts.px;
    } else if (opts?.ex !== undefined) {
      expiresAtMs = this.now() + opts.ex * 1000;
    }

    this.store.set(key, {
      value: structuredClone(value),
      expiresAtMs,
    });
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    let deleted = 0;
    for (const key of keys) {
      const hadKey = this.getEntry(key) !== undefined;
      if (hadKey) {
        this.store.delete(key);
        deleted++;
      }
      if (this.sets.delete(key)) {
        deleted++;
      }
    }
    return deleted;
  }

  async getdel<TData = unknown>(key: string): Promise<TData | null> {
    const entry = this.getEntry(key);
    if (!entry) {
      return null;
    }
    this.store.delete(key);
    return structuredClone(entry.value) as TData;
  }

  async incr(key: string): Promise<number> {
    const entry = this.getEntry(key);
    const current = entry ? Number(entry.value) : 0;
    const next = current + 1;
    this.store.set(key, {
      value: next,
      expiresAtMs: entry?.expiresAtMs,
    });
    return next;
  }

  async decr(key: string): Promise<number> {
    const entry = this.getEntry(key);
    const current = entry ? Number(entry.value) : 0;
    const next = current - 1;
    this.store.set(key, {
      value: next,
      expiresAtMs: entry?.expiresAtMs,
    });
    return next;
  }

  async pexpire(key: string, milliseconds: number): Promise<0 | 1> {
    const entry = this.getEntry(key);
    if (!entry) {
      return 0;
    }
    entry.expiresAtMs = this.now() + milliseconds;
    return 1;
  }

  async pttl(key: string): Promise<number> {
    const entry = this.getEntry(key);
    if (!entry) {
      return -2;
    }
    if (entry.expiresAtMs === undefined) {
      return -1;
    }
    return Math.max(0, entry.expiresAtMs - this.now());
  }

  async sadd<TData = string>(key: string, member: TData, ...members: TData[]): Promise<number> {
    let set = this.sets.get(key);
    if (!set) {
      set = new Set<string>();
      this.sets.set(key, set);
    }
    let added = 0;
    for (const item of [member, ...members]) {
      const normalized = String(item);
      if (!set.has(normalized)) {
        set.add(normalized);
        added++;
      }
    }
    return added;
  }

  async scard(key: string): Promise<number> {
    return this.sets.get(key)?.size ?? 0;
  }

  async sismember<TData = string>(key: string, member: TData): Promise<0 | 1> {
    return this.sets.get(key)?.has(String(member)) ? 1 : 0;
  }
}
