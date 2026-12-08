import type {
  ClientRateLimitInfo,
  IncrementResponse,
  Options,
  Store,
} from 'express-rate-limit';
import type { RedisClient } from './redisTokenStore.js';

let storeInstanceCounter = 0;

export interface RedisRateLimitStoreOptions {
  redis: RedisClient;
  prefix?: string;
}

/**
 * Distributed `express-rate-limit` `Store` backed by Redis.
 */
export class RedisRateLimitStore implements Store {
  readonly localKeys = false;
  readonly prefix: string;
  private readonly redis: RedisClient;
  private windowMs = 60_000;

  constructor(options: RedisRateLimitStoreOptions) {
    this.redis = options.redis;
    this.prefix = options.prefix ?? `rl:${++storeInstanceCounter}:`;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private formatKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const redisKey = this.formatKey(key);
    const raw = await this.redis.get<number | string>(redisKey);
    if (raw === null || raw === undefined) {
      return undefined;
    }
    const ttlMs = await this.redis.pttl(redisKey);
    return {
      totalHits: Number(raw),
      resetTime: ttlMs > 0 ? new Date(Date.now() + ttlMs) : undefined,
    };
  }

  async increment(key: string): Promise<IncrementResponse> {
    const redisKey = this.formatKey(key);
    const totalHits = await this.redis.incr(redisKey);
    if (totalHits === 1) {
      await this.redis.pexpire(redisKey, this.windowMs);
    }
    let ttlMs = await this.redis.pttl(redisKey);
    if (ttlMs < 0) {
      await this.redis.pexpire(redisKey, this.windowMs);
      ttlMs = this.windowMs;
    }
    return {
      totalHits,
      resetTime: new Date(Date.now() + ttlMs),
    };
  }

  async decrement(key: string): Promise<void> {
    await this.redis.decr(this.formatKey(key));
  }

  async resetKey(key: string): Promise<void> {
    await this.redis.del(this.formatKey(key));
  }
}
