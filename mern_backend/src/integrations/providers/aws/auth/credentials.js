import {
  GetCallerIdentityCommand,
  STSClient,
  AssumeRoleCommand,
} from '@aws-sdk/client-sts';
import { decryptSecret } from '../../../../utils/crypto.js';
import { providerFail } from '../../../core/shared/errors.js';

export function parseAwsCredentials(credentialsRef) {
  let parsed;
  try { parsed = JSON.parse(decryptSecret(credentialsRef)); } catch {
    throw providerFail(401, 'AWS_CREDENTIALS_INVALID', 'Stored AWS credentials are invalid. Reconnect AWS.');
  }
  if (!parsed?.accessKeyId || !parsed?.secretAccessKey || !parsed?.region
    || !parsed?.roleArn || !parsed?.externalId) {
    throw providerFail(401, 'AWS_CREDENTIALS_INVALID', 'Stored AWS credentials are incomplete. Reconnect AWS.');
  }
  return parsed;
}

export function sourceCredentials(credentials) {
  return {
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    ...(credentials.sessionToken ? { sessionToken: credentials.sessionToken } : {}),
  };
}

export function clearAwsCredentials(credentials) {
  if (!credentials) return;
  credentials.accessKeyId = '';
  credentials.secretAccessKey = '';
  credentials.sessionToken = '';
}

export async function getAwsIdentity(credentials) {
  const source = sourceCredentials(credentials);
  const sts = new STSClient({ region: credentials.region, credentials: source });
  try {
    const result = await sts.send(new GetCallerIdentityCommand({}));
    return { accountId: result.Account ?? null, arn: result.Arn ?? null, userId: result.UserId ?? null };
  } finally {
    sts.destroy();
    clearAwsCredentials(source);
  }
}

export async function assumeAwsRole(credentials, { sessionName = 'shipyard-control-plane', policy } = {}) {
  const source = sourceCredentials(credentials);
  const sts = new STSClient({ region: credentials.region, credentials: source });
  try {
    const result = await sts.send(new AssumeRoleCommand({
      RoleArn: credentials.roleArn,
      RoleSessionName: sessionName.replace(/[^A-Za-z0-9+=,.@_-]/g, '-').slice(0, 64),
      ExternalId: credentials.externalId,
      DurationSeconds: 3600,
      ...(policy ? { Policy: JSON.stringify(policy) } : {}),
    }));
    const c = result.Credentials;
    if (!c?.AccessKeyId || !c.SecretAccessKey || !c.SessionToken) {
      throw providerFail(502, 'AWS_ASSUME_ROLE_FAILED', 'AWS did not return temporary role credentials.');
    }
    return {
      accessKeyId: c.AccessKeyId,
      secretAccessKey: c.SecretAccessKey,
      sessionToken: c.SessionToken,
      ...(c.Expiration ? { expiration: new Date(c.Expiration) } : {}),
    };
  } finally {
    sts.destroy();
    clearAwsCredentials(source);
  }
}

export function createAwsCredentialsProvider(credentials, options = {}) {
  let cached = null;
  const provider = async () => {
    if (cached?.expiration instanceof Date && cached.expiration.getTime() > Date.now() + 60_000) return cached;
    cached = await assumeAwsRole(credentials, options);
    return cached;
  };
  provider.clear = () => {
    clearAwsCredentials(cached);
    cached = null;
  };
  return provider;
}
