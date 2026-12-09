import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { query } from './db/pool.js';
import { errorHandler, notFound } from './middleware/error.js';
import { asyncHandler } from './utils/asyncHandler.js';
import authRoutes from './modules/auth/routes.js';
import projectRoutes from './modules/projects/routes.js';
import serviceRoutes from './modules/services/routes.js';
import connectionRoutes from './modules/connections/routes.js';
import renderConnectionRoutes from './modules/render/routes.js';
import railwayConnectionRoutes from './modules/railway/routes.js';
import cloudflareConnectionRoutes from './modules/cloudflare/routes.js';
import {
  cloudflareCatalogRouter,
  cloudflareProjectResourceRouter,
} from './modules/cloudflare/resources/routes.js';
import deployTargetRoutes from './modules/targets/routes.js';
import { serviceDeploymentRoutes, deploymentRoutes } from './modules/deployments/routes.js';
import envVarRoutes from './modules/envvars/routes.js';
import databaseRoutes from './modules/database/routes.js';
import detectRoutes from './modules/detect/routes.js';
import linkRoutes from './modules/links/routes.js';
import internalRoutes from './modules/internal/routes.js';
import agentRoutes from './modules/agent/routes.js';

/**
 * Translates TRUST_PROXY into what `app.set('trust proxy', ...)` expects.
 *
 * Express accepts a hop count, a boolean, or a comma-separated list of trusted
 * addresses/subnets ('loopback', '10.0.0.0/8'). A bare number is the common
 * case and must be passed as a Number, not the string '1' -- as a string
 * Express treats it as an address list and trusts nothing.
 */
function parseTrustProxy(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  const hops = Number(value);
  return Number.isInteger(hops) && hops >= 0 ? hops : value;
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // Only when explicitly configured -- see the TRUST_PROXY comment in
  // config/env.js for why this is neither on nor off by default. Without it,
  // a proxied deployment makes `req.ip` the proxy's address, which collapses
  // the auth rate limiter below into one bucket shared by every user (and
  // express-rate-limit logs ERR_ERL_UNEXPECTED_X_FORWARDED_FOR saying so).
  if (env.TRUST_PROXY) app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));

  app.use(helmet());
  app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api/v1/auth', rateLimit({ windowMs: 15 * 60 * 1000, max: 120, standardHeaders: 'draft-7', legacyHeaders: false }));

  app.get('/api/v1/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/v1/ready', asyncHandler(async (_req, res) => {
    await query('SELECT 1');
    res.json({ status: 'ready' });
  }));

  app.use('/api/v1/auth', authRoutes);
  // Provider connections (Vercel OAuth / access token). Mounted before the
  // project tree because connecting is a prerequisite for deploying.
  // Render, Railway and Cloudflare each keep their own router so the whole
  // integration lives in its own module folder. Mounted BEFORE the shared
  // connections router: they all answer under /api/v1/connections, and these
  // own the /render, /railway and /cloudflare subtrees.
  app.use('/api/v1/connections/render', renderConnectionRoutes);
  app.use('/api/v1/connections/railway', railwayConnectionRoutes);
  app.use('/api/v1/connections/cloudflare', cloudflareConnectionRoutes);
  app.use('/api/v1/cloudflare', cloudflareCatalogRouter);
  app.use('/api/v1/connections', connectionRoutes);
  // `/integrations` is an alias of `/connections` kept from the Azure branch —
  // same router, so either path works and neither client needs changing.
  app.use('/api/v1/integrations', connectionRoutes);
  // Which targets a service type may deploy to, and whether this user can use
  // each one. Drives the target picker, so the frontend holds no provider list.
  app.use('/api/v1/deploy-targets', deployTargetRoutes);
  app.use('/api/v1/projects', projectRoutes);
  // Nested services: /api/v1/projects/:projectId/services
  app.use('/api/v1/projects/:projectId/services', serviceRoutes);
  // Deployments: nested for create/list, flat for read/logs/cancel.
  app.use('/api/v1/projects/:projectId/services/:serviceId/deployments', serviceDeploymentRoutes);
  // Environment variables: encrypted at rest, pushed to the provider on deploy.
  app.use('/api/v1/projects/:projectId/services/:serviceId/env', envVarRoutes);
  // The connection string behind a `database` node (Neon / MongoDB Atlas).
  app.use('/api/v1/projects/:projectId/services/:serviceId/database', databaseRoutes);
  // Read-only: what install/build/start commands the repo's root directory implies.
  app.use('/api/v1/projects/:projectId/services/:serviceId/detect', detectRoutes);
  // Cloudflare resource nodes (R2, D1, KV, TURN, Tunnels, etc.).
  app.use('/api/v1/projects/:projectId/cloudflare/resources', cloudflareProjectResourceRouter);
  // Database bindings: wiring a backend to a database node injects its
  // connection string as an environment variable on the backend.
  app.use('/api/v1/projects/:projectId/services/:serviceId/links', linkRoutes);
  app.use('/api/v1/deployments', deploymentRoutes);
  // The agent harness (LangGraph). Session-authenticated like the canvas, and
  // answers 501 while unconfigured rather than failing at boot.
  app.use('/api/v1/agent', agentRoutes);
  // Service-to-service (CMS / deployment worker), shared-secret auth, no session.
  app.use('/api/v1/internal', internalRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
