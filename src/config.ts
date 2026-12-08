import { z } from 'zod';

const nonEmptyString = z.string().trim().min(1);

const optionalTrimmedString = z
  .string()
  .optional()
  .transform((val) => (val && val.trim() !== '' ? val.trim() : undefined));

const optionalUrlString = z
  .string()
  .optional()
  .transform((val) => {
    if (!val || val.trim() === '') return undefined;
    return val.trim().replace(/\/+$/, '');
  })
  .pipe(z.string().url().optional());

function isVercelEnv(env: NodeJS.ProcessEnv): boolean {
  return env.VERCEL === '1' || env.VERCEL === 'true';
}

function normalizeHttpsUrl(rawHost: string): string {
  const trimmed = rawHost.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function resolveVercelPublicUrl(env: NodeJS.ProcessEnv): string | undefined {
  if (env.PUBLIC_URL && env.PUBLIC_URL.trim() !== '') {
    return env.PUBLIC_URL;
  }
  if (!isVercelEnv(env)) {
    return env.PUBLIC_URL;
  }

  const rawHost =
    env.VERCEL_ENV === 'production'
      ? env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || env.VERCEL_URL?.trim()
      : env.VERCEL_URL?.trim();

  if (!rawHost) {
    return undefined;
  }

  return normalizeHttpsUrl(rawHost);
}

function resolveDataDir(env: NodeJS.ProcessEnv): string | undefined {
  if (env.DATA_DIR && env.DATA_DIR.trim() !== '') {
    return env.DATA_DIR;
  }
  return isVercelEnv(env) ? '/tmp' : env.DATA_DIR;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);

const redirectUriSchema = z.string().url().refine((val) => {
  try {
    const url = new URL(val);
    if (LOOPBACK_HOSTS.has(url.hostname)) {
      return url.protocol === 'http:' || url.protocol === 'https:';
    }
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}, {
  message: 'Redirect URIs must use https:// unless targeting loopback (localhost or 127.0.0.1)',
});

export const DEFAULT_ALLOWED_REDIRECT_URIS = [
  'http://localhost',
  'http://127.0.0.1',
];

const configSchema = z.object({
  PUBLIC_URL: z
    .string()
    .trim()
    .url()
    .transform((url) => url.replace(/\/+$/, '')),
  LOGO_URL: z
    .string()
    .trim()
    .url()
    .optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATA_DIR: nonEmptyString,
  OAUTH_ADMIN_PASSWORD: nonEmptyString,
  OAUTH_ALLOWED_REDIRECT_URIS: z
    .string()
    .default(DEFAULT_ALLOWED_REDIRECT_URIS.join(','))
    .transform((raw) => {
      if (!raw || raw.trim() === '') return DEFAULT_ALLOWED_REDIRECT_URIS;
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    })
    .pipe(z.array(redirectUriSchema)),
  ACTUAL_SERVER_URL: z
    .string()
    .trim()
    .url()
    .transform((url) => url.replace(/\/+$/, '')),
  ACTUAL_PASSWORD: nonEmptyString,
  ACTUAL_SYNC_ID: nonEmptyString,
  ACTUAL_ENCRYPTION_PASSWORD: z
    .string()
    .optional()
    .transform((val) => (val && val.trim() !== '' ? val : undefined)),
  SYNC_TTL_SECONDS: z.coerce.number().int().min(0).default(30),
  IS_VERCEL: z.boolean(),
  UPSTASH_REDIS_REST_URL: optionalUrlString,
  UPSTASH_REDIS_REST_TOKEN: optionalTrimmedString,
  VERCEL_URL: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (!val || val.trim() === '') return undefined;
      try {
        return new URL(normalizeHttpsUrl(val)).hostname;
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Invalid VERCEL_URL hostname',
        });
        return z.NEVER;
      }
    }),
}).superRefine((data, ctx) => {
  const hasUrl = data.UPSTASH_REDIS_REST_URL !== undefined;
  const hasToken = data.UPSTASH_REDIS_REST_TOKEN !== undefined;

  if (data.IS_VERCEL && (!hasUrl || !hasToken)) {
    const message =
      'Upstash Redis credentials (UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN or KV_REST_API_URL/KV_REST_API_TOKEN) are required on Vercel. Attach Upstash Redis via `vercel install upstash` or the Vercel Marketplace.';
    if (!hasUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['UPSTASH_REDIS_REST_URL'],
        message,
      });
    }
    if (!hasToken) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['UPSTASH_REDIS_REST_TOKEN'],
        message,
      });
    }
    return;
  }

  if (hasUrl && !hasToken) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['UPSTASH_REDIS_REST_TOKEN'],
      message: 'UPSTASH_REDIS_REST_TOKEN is required when UPSTASH_REDIS_REST_URL is set',
    });
  } else if (hasToken && !hasUrl) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['UPSTASH_REDIS_REST_URL'],
      message: 'UPSTASH_REDIS_REST_URL is required when UPSTASH_REDIS_REST_TOKEN is set',
    });
  }
});

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = configSchema.safeParse({
    ...env,
    IS_VERCEL: isVercelEnv(env),
    DATA_DIR: resolveDataDir(env),
    PUBLIC_URL: resolveVercelPublicUrl(env),
    UPSTASH_REDIS_REST_URL:
      env.UPSTASH_REDIS_REST_URL?.trim() || env.KV_REST_API_URL?.trim() || undefined,
    UPSTASH_REDIS_REST_TOKEN:
      env.UPSTASH_REDIS_REST_TOKEN?.trim() || env.KV_REST_API_TOKEN?.trim() || undefined,
  });
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid startup configuration: ${details}`);
  }
  return result.data;
}
