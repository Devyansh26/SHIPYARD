import { z } from 'zod';
import { okJson, wrapTool } from './helpers.js';

export function registerProviderTools(server, client) {
  server.tool(
    'list_providers',
    'List all deployment providers (Vercel, Azure, Cloudflare Pages, Render, Railway, self-hosted Container), database providers (Neon, Atlas), and their current connection status.',
    {},
    wrapTool(async () => {
      const [connData, dbData, containerData] = await Promise.all([
        client.listConnections(),
        client.listDatabaseProviders().catch(() => ({ providers: [] })),
        client.getContainerTarget().catch((e) => ({ target: { type: 'container', reachable: false, error: { message: e.message } } })),
      ]);

      return okJson({
        deploymentProviders: connData.targets ?? {},
        supportedOAuthProviders: connData.supported ?? [],
        connections: connData.connections ?? [],
        containerTarget: containerData.target ?? null,
        databaseProviders: dbData.providers ?? [],
      });
    })
  );

  server.tool(
    'list_azure_subscriptions',
    'List all Microsoft Azure subscriptions available on the connected Azure account.',
    {},
    wrapTool(async () => okJson(await client.listAzureSubscriptions()))
  );

  server.tool(
    'select_azure_subscription',
    'Select the preferred Microsoft Azure subscription for deployments.',
    {
      subscriptionId: z.string().min(1).describe('Azure Subscription ID (GUID)'),
    },
    wrapTool(async ({ subscriptionId }) => okJson(await client.selectAzureSubscription(subscriptionId)))
  );
}
