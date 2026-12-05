import { z } from 'zod';
import { okJson, wrapTool } from './helpers.js';

export function registerEnvVarTools(server, client) {
  server.tool(
    'list_env_vars',
    'List environment variable keys, scopes, and sensitivity flags for a service (secret values remain masked server-side).',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('SHIPYARD service ID'),
    },
    wrapTool(async ({ projectId, serviceId }) => okJson(await client.listEnvVars(projectId, serviceId)))
  );

  server.tool(
    'set_env_var',
    'Create an encrypted environment variable on a service (value is encrypted server-side and not echoed back).',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('SHIPYARD service ID'),
      key: z.string().min(1).max(255).describe('Environment variable key (e.g. API_KEY)'),
      value: z.string().max(65536).describe('Environment variable value'),
      sensitive: z.boolean().optional().default(true).describe('Whether the variable is a secret (default: true)'),
      scope: z.enum(['all', 'production', 'preview']).optional().default('all'),
    },
    wrapTool(async ({ projectId, serviceId, key, value, sensitive, scope }) => {
      const res = await client.upsertEnvVar(projectId, serviceId, { key, value, sensitive, scope });
      return okJson({
        saved: true,
        var: res?.var ?? { key, sensitive, scope },
      });
    })
  );

  server.tool(
    'list_service_links',
    'List database or service-URL links wired into a service.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('Consumer service ID'),
    },
    wrapTool(async ({ projectId, serviceId }) => okJson(await client.listServiceLinks(projectId, serviceId)))
  );

  server.tool(
    'link_service',
    'Wire a service to a database node or another deployed service so its connection string or live URL is injected as an environment variable.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('Consumer service ID'),
      providerServiceId: z.string().min(1).describe('Provider service or database ID'),
      varName: z.string().optional().describe('Optional environment variable name override'),
    },
    wrapTool(async ({ projectId, serviceId, providerServiceId, varName }) =>
      okJson(await client.createServiceLink(projectId, serviceId, {
        providerServiceId,
        ...(varName ? { varName } : {}),
      }))
    )
  );
}
