import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../../middleware/auth.js';
import { validate } from '../../../middleware/validate.js';
import { asyncHandler } from '../../../utils/asyncHandler.js';
import { publicCatalog } from '../catalog/index.js';
import {
  discoverResources,
  provisionResource,
  importResource,
  deprovisionResource,
} from './service.js';

export const cloudflareCatalogRouter = Router();
cloudflareCatalogRouter.use(requireAuth);

/** Credential-free catalog of all supported Cloudflare services. */
cloudflareCatalogRouter.get('/catalog', (_req, res) => {
  res.json({ catalog: publicCatalog() });
});

/** Lists existing resources of `kind` in the user's Cloudflare account. */
cloudflareCatalogRouter.get('/discover/:kind', asyncHandler(async (req, res) => {
  const result = await discoverResources(req.userId, req.params.kind);
  res.json(result);
}));

export const cloudflareProjectResourceRouter = Router({ mergeParams: true });
cloudflareProjectResourceRouter.use(requireAuth);

const provisionSchema = z.object({
  kind: z.string().min(1).max(64),
  config: z.record(z.unknown()).optional(),
}).strict();

cloudflareProjectResourceRouter.post(
  '/:serviceId/provision',
  validate(provisionSchema),
  asyncHandler(async (req, res) => {
    const result = await provisionResource(
      req.userId,
      req.params.projectId,
      req.params.serviceId,
      req.body
    );
    res.status(201).json(result);
  })
);

const importSchema = z.object({
  kind: z.string().min(1).max(64),
  externalId: z.string().min(1).max(255),
  config: z.record(z.unknown()).optional(),
}).strict();

cloudflareProjectResourceRouter.post(
  '/:serviceId/import',
  validate(importSchema),
  asyncHandler(async (req, res) => {
    const result = await importResource(
      req.userId,
      req.params.projectId,
      req.params.serviceId,
      req.body
    );
    res.json(result);
  })
);

cloudflareProjectResourceRouter.delete(
  '/:serviceId/deprovision',
  asyncHandler(async (req, res) => {
    const result = await deprovisionResource(
      req.userId,
      req.params.projectId,
      req.params.serviceId
    );
    res.json(result);
  })
);
