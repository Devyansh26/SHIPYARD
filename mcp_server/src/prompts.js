import { z } from 'zod';

export function registerPrompts(server) {
  server.prompt(
    'deploy-service',
    'Inspect a service, verify its cloud provider connection, trigger a deployment, and monitor status/logs.',
    {
      projectId: z.string().describe('SHIPYARD project ID'),
      serviceId: z.string().describe('SHIPYARD service ID'),
    },
    ({ projectId, serviceId }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Deploy SHIPYARD service "${serviceId}" in project "${projectId}":`,
            '1. Call get_service to inspect its serviceType, repository, branch, and configured provider.',
            '2. Call list_providers to verify the target provider is connected (and if Azure, verify a subscription is selected).',
            '3. Call deploy_service to start the deployment.',
            '4. Poll get_deployment_status until it reaches a terminal state (healthy/failed/cancelled), and call get_deployment_logs to summarize the result and live URL.',
          ].join('\n'),
        },
      }],
    })
  );

  server.prompt(
    'diagnose-failed-deployment',
    'Diagnose why a SHIPYARD deployment failed across any cloud provider.',
    {
      deploymentId: z.string().describe('Failed deployment ID'),
    },
    ({ deploymentId }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Diagnose failed SHIPYARD deployment "${deploymentId}":`,
            '1. Call get_deployment_status to inspect status, errorMessage, provider, and configSnapshot.',
            '2. Call get_deployment_logs to retrieve build and runtime logs.',
            '3. Explain the root cause and suggest concrete configuration or code fixes.',
          ].join('\n'),
        },
      }],
    })
  );
}
