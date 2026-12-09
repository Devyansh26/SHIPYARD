import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { encryptSecret } from '../../utils/crypto.js';
import { getAwsIdentity, assumeAwsRole, clearAwsCredentials } from '../../integrations/providers/aws/auth/credentials.js';
import { findConnection, upsertConnection } from '../connections/repository.js';
import { query } from '../../db/pool.js';
import { providerFail } from '../../integrations/core/shared/errors.js';

function challengeToken(userId, payload) {
  return jwt.sign(payload, env.JWT_SECRET, { subject: String(userId), audience: 'shipyard-aws-connect', expiresIn: '10m' });
}

export async function startAwsConnection(userId, input) {
  let identity;
  try { identity = await getAwsIdentity(input); } catch {
    throw providerFail(401, 'AWS_CREDENTIALS_INVALID', 'AWS could not verify these credentials. Check the access key, secret, region, and optional session token.');
  } finally { clearAwsCredentials(input); }
  if (!identity.accountId || !identity.arn) {
    throw providerFail(401, 'AWS_IDENTITY_UNAVAILABLE', 'AWS did not return an account identity for these credentials.');
  }
  const externalId = `shipyard-${crypto.randomBytes(24).toString('hex')}`;
  const challenge = challengeToken(userId, {
    accountId: identity.accountId,
    callerArn: identity.arn,
    region: input.region,
    externalId,
  });
  return { challenge, externalId, callerArn: identity.arn, accountId: identity.accountId, region: input.region };
}

export async function completeAwsConnection(userId, { challenge, roleArn, ...input }) {
  let claims;
  try {
    claims = jwt.verify(challenge, env.JWT_SECRET, { audience: 'shipyard-aws-connect', subject: String(userId) });
  } catch {
    throw providerFail(400, 'AWS_CONNECTION_CHALLENGE_INVALID', 'AWS setup challenge expired. Start the connection again.');
  }
  if (input.region !== claims.region) {
    throw providerFail(400, 'AWS_REGION_CHANGED', 'AWS region changed during setup. Start the connection again.');
  }
  const credentials = {
    ...input,
    roleArn,
    externalId: claims.externalId,
  };
  let identity;
  let assumed;
  try {
    identity = await getAwsIdentity(credentials);
    if (identity.accountId !== claims.accountId || identity.arn !== claims.callerArn) {
      throw new Error('identity mismatch');
    }
    assumed = await assumeAwsRole(credentials, { sessionName: `shipyard-verify-${String(userId).slice(0, 24)}` });
    const roleIdentity = await getAwsIdentity({ ...credentials, ...assumed });
    if (roleIdentity.accountId !== claims.accountId) throw new Error('role account mismatch');
  } catch {
    throw providerFail(403, 'AWS_ROLE_NOT_ASSUMABLE', 'Could not assume the deployment role. Verify its ARN, trust policy, external ID, and sts:AssumeRole permission on the original principal.');
  } finally {
    clearAwsCredentials(assumed);
  }

  try {
    const credentialsRef = encryptSecret(JSON.stringify(credentials));
    const connection = await upsertConnection(userId, {
      providerType: 'aws',
      externalAccountId: claims.accountId,
      credentialsRef,
    });
    return { connection, roleArn, region: claims.region, callerArn: claims.callerArn };
  } finally { clearAwsCredentials(credentials); }
}

export async function awsConnectionStatus(userId) {
  const row = await findConnection(userId, 'aws');
  if (!row || row.connection_status !== 'active') {
    throw providerFail(404, 'AWS_NOT_CONNECTED', 'AWS is not connected.');
  }
  const credentials = JSON.parse((await import('../../utils/crypto.js')).decryptSecret(row.credentials_ref));
  let roleIdentity;
  let assumed;
  try {
    assumed = await assumeAwsRole(credentials, { sessionName: `shipyard-check-${String(userId).slice(0, 24)}` });
    roleIdentity = await getAwsIdentity({ ...credentials, ...assumed });
  } catch {
    throw providerFail(401, 'AWS_ROLE_UNAVAILABLE', 'AWS deployment role is no longer available. Recheck its trust policy and permissions.');
  } finally {
    clearAwsCredentials(assumed);
    clearAwsCredentials(credentials);
  }
  return {
    id: String(row.connection_id),
    providerType: 'aws',
    externalAccountId: row.external_account_id,
    accountId: roleIdentity.accountId,
    accountName: roleIdentity.accountId,
    roleArn: credentials.roleArn,
    region: credentials.region,
    externalId: credentials.externalId,
    status: row.connection_status,
  };
}

export async function revokeAwsAuthorization(userId, providerType) {
  if (!['aws', 'aws_amplify_github'].includes(providerType)) throw new Error('Unsupported AWS authorization type');
  if (providerType === 'aws') {
    const resources = await query(`SELECT 1 FROM services s
      JOIN projects p ON p.project_id=s.project_id
      WHERE p.user_id=$1
        AND ((s.service_config->'aws' ?| ARRAY['bucket','artifactBucket','codeBuildProjectName','codeBuildLogGroup','distributionId','originAccessControlId','repositoryName','appId','amplifyAppId','expressServiceArn','ecsServiceName','logGroup','managedLoadBalancerArn','managedTargetGroupArn','secretArns'])
          OR EXISTS (SELECT 1 FROM deployments d WHERE d.service_id=s.service_id AND d.config_snapshot->'provider'->>'type'='aws'
            AND (d.config_snapshot->'provider'->'awsMeta' ?| ARRAY['bucket','artifactBucket','codeBuildProjectName','codeBuildLogGroup','distributionId','originAccessControlId','repositoryName','appId','amplifyAppId','expressServiceArn','ecsServiceName','logGroup','managedLoadBalancerArn','managedTargetGroupArn','secretArns'])))
        AND s.service_config->'aws'->'cleanup'->>'status' IS DISTINCT FROM 'complete'
      LIMIT 1`, [userId]);
    if (resources.rows.length) {
      throw providerFail(409, 'AWS_RESOURCES_REQUIRE_CLEANUP', 'Delete AWS resources and wait for cleanup to complete before disconnecting AWS.');
    }
  }
  const { rows } = await query(`UPDATE provider_connections SET connection_status='revoked', credentials_ref='revoked'
    WHERE user_id=$1 AND provider_type=$2 AND connection_status='active' RETURNING connection_id`, [userId, providerType]);
  if (!rows.length) throw providerFail(404, 'NOT_FOUND', `No active ${providerType} connection to disconnect.`);
}
