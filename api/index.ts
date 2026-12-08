import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createActualBudgetGateway } from '../src/gateway/actualBudgetGateway.js';

/**
 * Creates a configured Express application for Vercel without eagerly
 * initializing the Target Budget at module load time.
 */
export function createVercelApp(env: NodeJS.ProcessEnv = process.env): Express {
  const config = loadConfig(env);
  const budgetGateway = createActualBudgetGateway({
    dataDir: path.join(config.DATA_DIR, 'budget-cache'),
    serverURL: config.ACTUAL_SERVER_URL,
    password: config.ACTUAL_PASSWORD,
    syncId: config.ACTUAL_SYNC_ID,
    encryptionPassword: config.ACTUAL_ENCRYPTION_PASSWORD,
    syncTtlSeconds: config.SYNC_TTL_SECONDS,
    signalTarget: process,
  });

  return createApp({ config, budgetGateway });
}

/**
 * Returns a lazy-initialized request handler that builds the Express app on
 * first invocation and reuses it across warm serverless calls.
 */
export function createVercelHandler(
  env: NodeJS.ProcessEnv = process.env,
): RequestListener {
  let app: Express | undefined;
  return (req: IncomingMessage, res: ServerResponse) => {
    app ??= createVercelApp(env);
    app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
  };
}

const defaultHandler = createVercelHandler();

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  defaultHandler(req, res);
}
