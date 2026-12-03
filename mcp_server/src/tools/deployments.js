import { z } from 'zod';
import { okJson, wrapTool } from './helpers.js';

export function registerDeploymentTools(server, client) {
  server.tool(
    'deploy_service',
    'Trigger a deployment for a SHIPYARD service onto its configured cloud platform (Vercel, Azure, Cloudflare Pages, Render, Railway, or self-hosted Container).',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('SHIPYARD service ID'),
      branch: z.string().optional().describe('Override branch to deploy'),
      target: z.enum(['production', 'preview']).optional().describe('Deployment target environment'),
    },
    wrapTool(async ({ projectId, serviceId, branch, target }) => {
      const payload = {};
      if (branch) payload.branch = branch;
      if (target) payload.target = target;
      return okJson(await client.deployService(projectId, serviceId, payload));
    })
  );

  server.tool(
    'list_deployments',
    'List recent deployments for a service (automatically syncs non-terminal deployments with the cloud provider).',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('SHIPYARD service ID'),
    },
    wrapTool(async ({ projectId, serviceId }) => okJson(await client.listDeployments(projectId, serviceId)))
  );

  server.tool(
    'get_deployment_status',
    'Sync and return the current status, error message, and live URL of a deployment across any provider.',
    {
      deploymentId: z.string().min(1).describe('Deployment ID'),
    },
    wrapTool(async ({ deploymentId }) => okJson(await client.getDeployment(deploymentId)))
  );

  server.tool(
    'get_deployment_logs',
    'Fetch build and deployment logs for a deployment from its cloud provider.',
    {
      deploymentId: z.string().min(1).describe('Deployment ID'),
    },
    wrapTool(async ({ deploymentId }) => okJson(await client.getDeploymentLogs(deploymentId)))
  );

  server.tool(
    'cancel_deployment',
    'Cancel an active deployment on its cloud provider.',
    {
      deploymentId: z.string().min(1).describe('Deployment ID'),
    },
    wrapTool(async ({ deploymentId }) => okJson(await client.cancelDeployment(deploymentId)))
  );

  server.tool(
    'get_latest_commit',
    'Check the GitHub branch HEAD commit and whether the service is already up-to-date.',
    {
      projectId: z.string().min(1).describe('SHIPYARD project ID'),
      serviceId: z.string().min(1).describe('SHIPYARD service ID'),
    },
    wrapTool(async ({ projectId, serviceId }) => okJson(await client.getLatestCommit(projectId, serviceId)))
  );
}
