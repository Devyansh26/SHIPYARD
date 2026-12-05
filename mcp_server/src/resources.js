import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';

export function registerResources(server, client) {
  server.resource(
    'providers',
    'shipyard://providers',
    { description: 'All registered SHIPYARD deployment & database providers and active connections', mimeType: 'application/json' },
    async (uri) => {
      const [connData, dbData] = await Promise.all([
        client.listConnections(),
        client.listDatabaseProviders().catch(() => ({ providers: [] })),
      ]);
      return {
        contents: [{
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({
            targets: connData.targets ?? {},
            connections: connData.connections ?? [],
            databaseProviders: dbData.providers ?? [],
          }, null, 2),
        }],
      };
    }
  );

  server.resource(
    'projects',
    'shipyard://projects',
    { description: 'All SHIPYARD projects owned by the authenticated user', mimeType: 'application/json' },
    async (uri) => {
      const data = await client.listProjects();
      return {
        contents: [{
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(data, null, 2),
        }],
      };
    }
  );

  server.resource(
    'deployment-logs',
    new ResourceTemplate('shipyard://deployments/{deploymentId}/logs', { list: undefined }),
    { description: 'Build and deployment logs for a specific SHIPYARD deployment', mimeType: 'application/json' },
    async (uri, { deploymentId }) => {
      const data = await client.getDeploymentLogs(String(deploymentId));
      return {
        contents: [{
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(data, null, 2),
        }],
      };
    }
  );
}
