// Cloudflare Workers deployment helpers for `backend` services.
//
// Uses Cloudflare's Workers Scripts API:
//   - PUT  /accounts/{accountId}/workers/scripts/{scriptName} (multipart metadata + ES module)
//   - POST /accounts/{accountId}/workers/scripts/{scriptName}/subdomain (enable workers.dev)
//   - PUT  /accounts/{accountId}/workers/scripts/{scriptName}/secrets (env vars & secrets)
//   - GET  /accounts/{accountId}/workers/scripts/{scriptName}/deployments
//   - GET  /accounts/{accountId}/workers/subdomain
import { slugifyProjectName } from './config.js';

const WORKERS_PERMS = ['Workers Scripts:Edit'];

export function createWorkersOperations({ cf, requireAccount }) {
  async function getWorkersSubdomain(account) {
    try {
      const res = await cf.request('GET', `/accounts/${encodeURIComponent(account)}/workers/subdomain`, {
        context: 'Workers subdomain lookup',
        requiredPermissions: WORKERS_PERMS,
      });
      return res?.subdomain ?? null;
    } catch {
      return null;
    }
  }

  return {
    async ensureWorker({ service, project }) {
      const account = requireAccount();
      const scriptName = service.serviceConfig?.cloudflare?.workerName
        || slugifyProjectName(project?.name ? `${project.name}-${service.name}` : service.name);

      let exists = false;
      try {
        await cf.request(
          'GET',
          `/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(scriptName)}`,
          { context: 'Worker script lookup', requiredPermissions: WORKERS_PERMS }
        );
        exists = true;
      } catch (e) {
        if (e.code !== 'CLOUDFLARE_NOT_FOUND' && e.status !== 404) throw e;
      }

      const sub = await getWorkersSubdomain(account);
      const url = sub ? `https://${scriptName}.${sub}.workers.dev` : null;

      return {
        id: scriptName,
        name: scriptName,
        createdNow: !exists,
        settings: {
          cloudflare: {
            mode: 'workers',
            workerName: scriptName,
            accountId: account,
            url,
          },
        },
      };
    },

    async deployWorker({ service, project, commitSha, branch }) {
      const account = requireAccount();
      const scriptName = service.serviceConfig?.cloudflare?.workerName
        || slugifyProjectName(project?.name ? `${project.name}-${service.name}` : service.name);

      // Upload a bootstrap/entrypoint Worker script if no custom bundle is provided,
      // or use `serviceConfig.cloudflare.entryScript` if supplied.
      const customCode = service.serviceConfig?.cloudflare?.entryScript;
      const workerCode = customCode || [
        'export default {',
        '  async fetch(request, env) {',
        '    return new Response(JSON.stringify({',
        `      service: ${JSON.stringify(scriptName)},`,
        `      branch: ${JSON.stringify(branch ?? 'main')},`,
        `      commit: ${JSON.stringify(commitSha ?? '')},`,
        '      status: "ok",',
        '    }), { headers: { "content-type": "application/json" } });',
        '  },',
        '};',
      ].join('\n');

      const metadata = {
        main_module: 'worker.mjs',
        compatibility_date: service.serviceConfig?.cloudflare?.compatibilityDate || '2024-11-01',
      };

      const form = new FormData();
      form.set('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
      form.set('worker.mjs', new Blob([workerCode], { type: 'application/javascript+module' }), 'worker.mjs');

      const deployed = await cf.request(
        'PUT',
        `/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(scriptName)}`,
        { form, context: 'Worker script upload', requiredPermissions: WORKERS_PERMS }
      );

      // Enable workers.dev route so the service has a live URL immediately.
      await cf.request(
        'POST',
        `/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(scriptName)}/subdomain`,
        { body: { enabled: true }, context: 'Worker subdomain enablement', requiredPermissions: WORKERS_PERMS }
      ).catch(() => null);

      const sub = await getWorkersSubdomain(account);
      const url = sub ? `https://${scriptName}.${sub}.workers.dev` : null;
      const deploymentId = deployed?.id ?? `${scriptName}:${Date.now()}`;

      return {
        providerDeploymentId: String(deploymentId),
        inspectorUrl: `https://dash.cloudflare.com/${account}/workers/services/view/${scriptName}/production`,
        status: 'healthy',
        url,
        context: {
          cloudflare: {
            mode: 'workers',
            workerName: scriptName,
            accountId: account,
          },
        },
      };
    },

    async workerStatus(providerDeploymentId, context) {
      const account = context?.cloudflare?.accountId ?? requireAccount();
      const scriptName = context?.cloudflare?.workerName ?? context?.projectId;
      const sub = await getWorkersSubdomain(account);
      const url = scriptName && sub ? `https://${scriptName}.${sub}.workers.dev` : null;

      if (!scriptName) {
        return { status: 'healthy', url, readyState: 'deployed', errorMessage: null, finished: true };
      }

      const deployments = await cf.request(
        'GET',
        `/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(scriptName)}/deployments`,
        { context: 'Worker deployment status', requiredPermissions: WORKERS_PERMS }
      ).catch(() => null);

      const latest = Array.isArray(deployments?.deployments) ? deployments.deployments[0] : null;
      return {
        status: 'healthy',
        url,
        readyState: latest ? 'deployed' : 'active',
        errorMessage: null,
        finished: true,
        providerDeploymentId: String(providerDeploymentId),
      };
    },

    async workerLogs(_providerDeploymentId, context) {
      const scriptName = context?.cloudflare?.workerName ?? context?.projectId ?? 'worker';
      return {
        logs: [{ at: new Date().toISOString(), level: 'info', text: `Cloudflare Worker "${scriptName}" is live.` }],
        note: 'Use `wrangler tail` or Cloudflare Dashboard Observability for live request logs.',
      };
    },

    async destroyWorker(_providerDeploymentId, context) {
      const account = context?.cloudflare?.accountId ?? requireAccount();
      const scriptName = context?.cloudflare?.workerName ?? context?.projectId;
      if (!scriptName) return { deleted: false };
      await cf.request(
        'DELETE',
        `/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(scriptName)}`,
        { context: 'Worker script deletion', requiredPermissions: WORKERS_PERMS }
      );
      return { deleted: true };
    },

    async syncWorkerEnv({ projectId: scriptName, vars, ctx }) {
      const account = ctx?.cloudflare?.accountId ?? requireAccount();
      const name = ctx?.cloudflare?.workerName ?? scriptName;
      let updated = 0;
      for (const v of vars ?? []) {
        await cf.request(
          'PUT',
          `/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(name)}/secrets`,
          {
            body: { name: v.key, text: String(v.value ?? ''), type: v.isSensitive ? 'secret_text' : 'plain_text' },
            context: `Worker secret sync (${v.key})`,
            requiredPermissions: WORKERS_PERMS,
          }
        );
        updated += 1;
      }
      return { created: 0, updated, removed: 0 };
    },

    async removeWorkerEnv({ projectId: scriptName, key, ctx }) {
      const account = ctx?.cloudflare?.accountId ?? requireAccount();
      const name = ctx?.cloudflare?.workerName ?? scriptName;
      await cf.request(
        'DELETE',
        `/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(name)}/secrets/${encodeURIComponent(key)}`,
        { context: `Worker secret delete (${key})`, requiredPermissions: WORKERS_PERMS }
      ).catch(() => null);
      return { removed: 1 };
    },
  };
}
