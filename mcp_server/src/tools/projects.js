import { z } from 'zod';
import { okJson, wrapTool } from './helpers.js';

export function registerProjectTools(server, client) {
  server.tool(
    'list_projects',
    'List all SHIPYARD projects owned by the authenticated user.',
    {},
    wrapTool(async () => okJson(await client.listProjects()))
  );

  server.tool(
    'get_project',
    'Get details of a specific SHIPYARD project by ID.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
    },
    wrapTool(async ({ projectId }) => okJson(await client.getProject(projectId)))
  );

  server.tool(
    'create_project',
    'Create a new SHIPYARD project linked to a GitHub repository.',
    {
      name: z.string().min(2).max(64).describe('Project name'),
      githubUrl: z.string().min(1).describe('GitHub repository URL or owner/repo'),
    },
    wrapTool(async ({ name, githubUrl }) => okJson(await client.createProject({ name, githubUrl })))
  );

  server.tool(
    'list_services',
    'List all services (frontend, backend, database) in a SHIPYARD project.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
    },
    wrapTool(async ({ projectId }) => okJson(await client.listServices(projectId)))
  );

  server.tool(
    'get_service',
    'Get full configuration of a service, including its target deployment provider and serviceConfig.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('SHIPYARD service ID'),
    },
    wrapTool(async ({ projectId, serviceId }) => okJson(await client.getService(projectId, serviceId)))
  );

  server.tool(
    'create_service',
    'Create a new frontend, backend, or database service in a SHIPYARD project.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      name: z.string().min(2).max(64).describe('Service name'),
      serviceType: z.enum(['frontend', 'backend', 'database', 'resource']).describe('Service type'),
      repository: z.string().min(1).optional().describe('GitHub repository (owner/repo or URL); optional for resource nodes'),
      branch: z.string().optional().describe('Git branch (default: main)'),
      rootDirectory: z.string().optional().describe('Monorepo subdirectory (default: .)'),
      buildCommand: z.string().optional().describe('Build command'),
      startCommand: z.string().optional().describe('Start command'),
      provider: z.enum(['vercel', 'azure', 'cloudflare', 'render', 'railway', 'container']).optional()
        .describe('Target deployment provider for frontend or backend services'),
      serviceConfig: z.record(z.unknown()).optional().describe('Provider-specific configuration object'),
    },
    wrapTool(async ({ projectId, provider, serviceConfig, ...rest }) => {
      const mergedConfig = {
        ...(serviceConfig ?? {}),
        ...(provider ? { provider } : {}),
      };
      return okJson(await client.createService(projectId, {
        ...rest,
        ...(Object.keys(mergedConfig).length > 0 ? { serviceConfig: mergedConfig } : {}),
      }));
    })
  );

  server.tool(
    'update_service',
    'Update a service configuration, including switching its deployment provider (vercel, azure, cloudflare, render, railway, container) or build/start commands.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('SHIPYARD service ID'),
      branch: z.string().optional().describe('Git branch'),
      rootDirectory: z.string().optional().describe('Root directory'),
      buildCommand: z.string().nullable().optional().describe('Build command'),
      preDeployCommand: z.string().nullable().optional().describe('Pre-deploy command'),
      startCommand: z.string().nullable().optional().describe('Start command'),
      provider: z.enum(['vercel', 'azure', 'cloudflare', 'render', 'railway', 'container']).optional()
        .describe('Switch target deployment provider'),
      serviceConfig: z.record(z.unknown()).optional().describe('Provider-specific configuration to merge into serviceConfig'),
    },
    wrapTool(async ({ projectId, serviceId, provider, serviceConfig, ...rest }) => {
      let nextConfig = serviceConfig;
      if (provider || serviceConfig) {
        const current = await client.getService(projectId, serviceId);
        nextConfig = {
          ...(current?.service?.serviceConfig ?? {}),
          ...(serviceConfig ?? {}),
          ...(provider ? { provider } : {}),
        };
      }
      return okJson(await client.updateService(projectId, serviceId, {
        ...rest,
        ...(nextConfig ? { serviceConfig: nextConfig } : {}),
      }));
    })
  );
}
