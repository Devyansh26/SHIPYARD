import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createShipyardClient } from './client.js';
import { registerProviderTools } from './tools/providers.js';
import { registerProjectTools } from './tools/projects.js';
import { registerDeploymentTools } from './tools/deployments.js';
import { registerEnvVarTools } from './tools/envvars.js';
import { registerCloudflareTools } from './tools/cloudflare.js';
import { registerResources } from './resources.js';
import { registerPrompts } from './prompts.js';

/**
 * Builds and configures the SHIPYARD MCP server with all unified
 * deployment-platform tools, resources, and prompts.
 */
export function createShipyardMcpServer(client = createShipyardClient()) {
  const server = new McpServer({
    name: 'shipyard',
    version: '0.1.0',
  });

  registerProviderTools(server, client);
  registerProjectTools(server, client);
  registerDeploymentTools(server, client);
  registerEnvVarTools(server, client);
  registerCloudflareTools(server, client);
  registerResources(server, client);
  registerPrompts(server);

  return server;
}
