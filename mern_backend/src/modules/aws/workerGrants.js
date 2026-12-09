import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { getOwnedDeployment, getOwnedService } from '../deployments/repository.js';
import { loadGithubToken } from '../auth/tokens.js';
import { query } from '../../db/pool.js';

const key = crypto.createHmac('sha256', env.JWT_SECRET).update('shipyard:aws-worker-grant:v1').digest();
export function issueAwsWorkerGrant(claims, operation, scope) {
  return jwt.sign({ ...claims, operation, scope, jti: crypto.randomUUID() }, key, {
    subject: String(claims.userId), audience: 'shipyard-aws-worker', expiresIn: '1h',
  });
}

function verifyGrant(token, operation) {
  const claims = jwt.verify(token, key, { audience: 'shipyard-aws-worker' });
  if (claims.operation !== operation || !claims.jobId || !claims.serviceId
    || !claims.deploymentId || !claims.userId || !claims.accountId
    || !claims.revision || !claims.scope || String(claims.sub) !== String(claims.userId)) throw new Error('invalid grant');
  if (operation === 'source' && (claims.scope.repository !== claims.repository || claims.scope.revision !== claims.revision)) throw new Error('invalid source scope');
  return claims;
}

async function ownedClaims(token, operation) {
  const claims = verifyGrant(token, operation);
  const row = await getOwnedDeployment(claims.userId, claims.deploymentId);
  await getOwnedService(claims.userId, claims.projectId, claims.serviceId);
  if (String(row.service_id) !== claims.serviceId || String(row.project_id) !== claims.projectId || row.commit_sha !== claims.revision
    || row.config_snapshot?.github?.fullName !== claims.repository
    || String(row.config_snapshot?.provider?.jobId) !== claims.jobId
    || row.config_snapshot?.aws?.accountId !== claims.accountId
    || row.config_snapshot?.provider?.[`${operation}GrantJti`] !== claims.jti) {
    throw Object.assign(new Error('AWS job grant is no longer valid'), { status: 403, code: 'AWS_GRANT_INVALID' });
  }
  return claims;
}

export async function getAwsJobSource(token) {
  const claims = await ownedClaims(token, 'source');
  const consumed = await query(`UPDATE deployments SET config_snapshot=jsonb_set(config_snapshot,'{provider,sourceGrantJti}','"consumed"'::jsonb,true)
    WHERE deployment_id=$1 AND service_id=$2 AND config_snapshot #>> '{provider,sourceGrantJti}'=$3
    RETURNING deployment_id`, [claims.deploymentId, claims.serviceId, claims.jti]);
  if (!consumed.rows.length) throw Object.assign(new Error('AWS source grant has already been used'), { status: 403, code: 'AWS_GRANT_REPLAYED' });
  const githubToken = await loadGithubToken(claims.userId);
  const url = `https://api.github.com/repos/${claims.repository}/tarball/${claims.revision}`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${githubToken}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw Object.assign(new Error(`GitHub source retrieval failed (${response.status})`), { status: 502, code: 'GITHUB_SOURCE_FAILED' });
  return response;
}

export function grantJti(token) {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).jti; }
  catch { return null; }
}