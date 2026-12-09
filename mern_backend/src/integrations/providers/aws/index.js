import { createAwsClients } from './client/awsClients.js';
import { getAwsIdentity } from './auth/credentials.js';
import { ensureAwsProject, startAmplifyDeployment, startAwsSourceBuild, getAwsStatus, getAwsLogs, cancelAwsBuild, cleanupAwsDeploymentBuild, finalizeAwsUpload, syncAwsRuntimeSecrets, removeAwsEnv } from './deployments/index.js';

/** AWS operations use the provider adapter; source builds run in AWS CodeBuild. */
export function createAwsAdapter({ credentialsRef, externalAccountId = null }) {
  async function withClients(operation) {
    const clients = createAwsClients(credentialsRef, {}, externalAccountId);
    try { return await operation(clients); }
    finally { clients.close(); }
  }
  return {
    providerType: 'aws',
    async verify() {
      return withClients(async (clients) => {
        const { accountId, arn } = await getAwsIdentity(clients.credentials);
        return { accountId, accountName: accountId, scope: 'account', metadata: { arn, region: clients.credentials.region } };
      });
    },
    async ensureProject(spec) { return withClients((clients) => ensureAwsProject(clients, spec)); },
    async deploy(spec) { return withClients((clients) => {
      if (spec.aws?.deploymentType === 'amplify') {
        return startAmplifyDeployment(clients, { appId: spec.projectId, branch: spec.ref, commitSha: spec.commitSha, envVars: spec.envVars });
      }
      return startAwsSourceBuild(clients, spec.awsBuild);
    }); },
    async status(providerDeploymentId, context = {}) { return withClients((clients) => getAwsStatus(clients, providerDeploymentId, context)); },
    async logs(providerDeploymentId, context = {}) { return withClients((clients) => getAwsLogs(clients, providerDeploymentId, { ...context, context })); },
    async destroy(providerDeploymentId, context = {}) { return withClients(async (clients) => {
      return cancelAwsBuild(clients, providerDeploymentId, context);
    }); },
    async syncEnv({ vars, context = {} }) { return withClients((clients) => {
      const type = context.aws?.deploymentType;
      if (['ecs_express', 'ecs_fargate'].includes(type)) return syncAwsRuntimeSecrets(clients, context.serviceId, vars);
      return { created: 0, updated: 0, removed: 0, keys: vars.map((v) => v.key) };
    }); },
    async removeEnv({ key, context = {} }) { return withClients((clients) => removeAwsEnv(clients, context, key)); },
    async finalizeUpload(context = {}) { return withClients((clients) => finalizeAwsUpload(clients, context)); },
    async cleanupBuildArtifacts(context = {}) { return withClients((clients) => cleanupAwsDeploymentBuild(clients, context)); },
    close() {},
  };
}
