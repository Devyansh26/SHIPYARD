import { z } from 'zod';
import { okJson, wrapTool } from './helpers.js';

export function registerCloudflareTools(server, client) {
  server.tool(
    'list_cloudflare_catalog',
    'List all supported Cloudflare services (R2, D1, KV, TURN, Tunnels, AI, Turnstile, custom_api, etc.) and their required permissions and env outputs.',
    {},
    wrapTool(async () => okJson(await client.listCloudflareCatalog()))
  );

  server.tool(
    'check_cloudflare_capabilities',
    'Check which Cloudflare services the connected user token has permissions for.',
    {},
    wrapTool(async () => okJson(await client.getCloudflareCapabilities()))
  );

  server.tool(
    'discover_cloudflare_resources',
    'List existing resources of a given Cloudflare kind (e.g. r2, d1, kv, turn, tunnel) in the user account.',
    {
      kind: z.string().min(1).describe('Cloudflare catalog kind (e.g. r2, d1, kv, turn, tunnel)'),
    },
    wrapTool(async ({ kind }) => okJson(await client.discoverCloudflareResources(kind)))
  );

  server.tool(
    'provision_cloudflare_resource',
    'Provision a new Cloudflare resource (R2 bucket, D1 DB, TURN key, Tunnel, etc.) on a resource-type service node.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('SHIPYARD resource service ID'),
      kind: z.string().min(1).describe('Cloudflare catalog kind'),
      config: z.record(z.unknown()).optional().describe('Provisioning fields defined by the catalog manifest'),
    },
    wrapTool(async ({ projectId, serviceId, kind, config }) =>
      okJson(await client.provisionCloudflareResource(projectId, serviceId, { kind, config }))
    )
  );

  server.tool(
    'import_cloudflare_resource',
    'Import an existing Cloudflare resource into a SHIPYARD resource node.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('SHIPYARD resource service ID'),
      kind: z.string().min(1).describe('Cloudflare catalog kind'),
      externalId: z.string().min(1).describe('Existing Cloudflare resource ID or name'),
      config: z.record(z.unknown()).optional().describe('Additional import fields/secrets'),
    },
    wrapTool(async ({ projectId, serviceId, kind, externalId, config }) =>
      okJson(await client.importCloudflareResource(projectId, serviceId, { kind, externalId, config }))
    )
  );
}
