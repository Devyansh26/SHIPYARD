import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { BatchCheckLayerAvailabilityCommand, CompleteLayerUploadCommand, ECRClient, InitiateLayerUploadCommand, PutImageCommand, UploadLayerPartCommand } from '@aws-sdk/client-ecr';
import { CloudFrontClient, CreateInvalidationCommand } from '@aws-sdk/client-cloudfront';
import { assumeAwsRole } from '../auth/credentials.js';
import { providerFail } from '../../../core/shared/errors.js';

const MIME = new Map([['.html','text/html; charset=utf-8'],['.css','text/css; charset=utf-8'],['.js','text/javascript; charset=utf-8'],['.json','application/json'],['.svg','image/svg+xml'],['.png','image/png'],['.jpg','image/jpeg'],['.jpeg','image/jpeg'],['.webp','image/webp'],['.ico','image/x-icon'],['.woff2','font/woff2']]);
const sha256 = (value) => `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
const finalizing = new Map();

function artifactLocation(meta, bucket, key) {
  if (!meta.artifactBucket || !String(meta.artifactPrefix || '').startsWith(`shipyard-artifacts/${meta.serviceId}/`)) throw providerFail(403, 'AWS_ARTIFACT_SCOPE_INVALID', 'AWS build artifact scope is invalid.');
  return { bucket: meta.artifactBucket, key: `${meta.artifactPrefix}${key}` };
}

async function listArtifactKeys(s3, meta) {
  const keys = [];
  let token;
  do {
    const res = await s3.send(new ListObjectsV2Command({ Bucket: meta.artifactBucket, Prefix: meta.artifactPrefix, ContinuationToken: token }));
    for (const item of res.Contents ?? []) if (item.Key && item.Key !== meta.artifactPrefix) keys.push(item.Key);
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

async function objectBuffer(s3, bucket, key, maxBytes = 1024 * 1024 * 1024) {
  const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (Number(response.ContentLength ?? 0) > maxBytes) throw providerFail(413, 'AWS_BUILD_ARTIFACT_TOO_LARGE', 'AWS build artifact exceeds the supported size.');
  return Buffer.from(await response.Body.transformToByteArray());
}

function dockerSaveFiles(tar) {
  const files = new Map();
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = header.subarray(0, 100).toString().replace(/\0.*$/s, '');
    const prefix = header.subarray(345, 500).toString().replace(/\0.*$/s, '');
    const fullName = prefix ? `${prefix}/${name}` : name;
    const size = Number.parseInt(header.subarray(124, 136).toString().replace(/\0.*$/s, '').trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw providerFail(400, 'AWS_DOCKER_ARCHIVE_INVALID', 'The image artifact has an invalid tar entry.');
    const start = offset + 512;
    const end = start + size;
    if (end > tar.length) throw providerFail(400, 'AWS_DOCKER_ARCHIVE_INVALID', 'The image artifact is truncated.');
    if (fullName === 'manifest.json' || fullName.endsWith('.json') || fullName.endsWith('/layer.tar')) files.set(fullName, tar.subarray(start, end));
    offset = start + Math.ceil(size / 512) * 512;
  }
  return files;
}

export async function uploadDockerImage(ecr, repoName, imageTag, tar) {
  const files = dockerSaveFiles(tar);
  const manifests = JSON.parse(files.get('manifest.json')?.toString('utf8') ?? '[]');
  const image = manifests[0];
  if (!image?.Config || !Array.isArray(image.Layers) || image.Layers.length === 0) throw providerFail(400, 'AWS_DOCKER_ARCHIVE_INVALID', 'The image artifact does not contain a Docker image.');
  const config = files.get(image.Config);
  if (!config) throw providerFail(400, 'AWS_DOCKER_ARCHIVE_INVALID', 'The image configuration is missing.');
  const configDescriptor = { mediaType: 'application/vnd.docker.container.image.v1+json', size: config.length, digest: sha256(config) };
  const layers = [];
  for (const path of image.Layers) {
    const layer = files.get(path);
    if (!layer) throw providerFail(400, 'AWS_DOCKER_ARCHIVE_INVALID', 'An image layer is missing.');
    const compressed = gzipSync(layer, { level: 6, mtime: 0 });
    const digest = sha256(compressed);
    const known = await ecr.send(new BatchCheckLayerAvailabilityCommand({ repositoryName: repoName, layerDigests: [digest] }));
    if (known.layers?.[0]?.layerAvailability !== 'AVAILABLE') {
      const upload = await ecr.send(new InitiateLayerUploadCommand({ repositoryName: repoName }));
      const partSize = Math.max(5 * 1024 * 1024, Number(upload.partSize ?? 10 * 1024 * 1024));
      for (let first = 0; first < compressed.length; first += partSize) {
        const part = compressed.subarray(first, Math.min(first + partSize, compressed.length));
        await ecr.send(new UploadLayerPartCommand({ repositoryName: repoName, layerUploadId: upload.uploadId, partFirstByte: first, partLastByte: first + part.length - 1, layerPartBlob: part }));
      }
      await ecr.send(new CompleteLayerUploadCommand({ repositoryName: repoName, layerUploadId: upload.uploadId, layerDigests: [digest] })).catch((error) => {
        if (error.name !== 'LayerAlreadyExistsException') throw error;
      });
    }
    layers.push({ mediaType: 'application/vnd.docker.image.rootfs.diff.tar.gzip', size: compressed.length, digest });
    compressed.fill(0);
  }
  const manifest = JSON.stringify({ schemaVersion: 2, mediaType: 'application/vnd.docker.distribution.manifest.v2+json', config: configDescriptor, layers });
  await ecr.send(new PutImageCommand({ repositoryName: repoName, imageTag, imageManifest: manifest, imageManifestMediaType: 'application/vnd.docker.distribution.manifest.v2+json' })).catch((error) => {
    if (!['ImageAlreadyExistsException','ImageTagAlreadyExistsException'].includes(error.name)) throw error;
  });
}

async function finalizeAwsCodeBuildOnce(clients, { build, context = {} }) {
  const meta = context.awsMeta ?? {};
  if (meta.finalizedBuildId === build.id) return { status: meta.deploymentType === 's3_cloudfront' ? 'healthy' : 'deploying', url: meta.url ?? null, meta: {}, finished: meta.deploymentType === 's3_cloudfront' };
  if (build.id !== meta.codeBuildBuildId || build.projectName !== meta.codeBuildProjectName
    || !Array.isArray(build.environment?.environmentVariables)) {
    throw providerFail(403, 'AWS_CODEBUILD_IDENTITY_INVALID', 'AWS build identity does not match the deployment.');
  }
  const variables = Object.fromEntries(build.environment.environmentVariables.map((item) => [item.name, item.value]));
  if (variables.SHIPYARD_DEPLOYMENT_ID !== String(meta.deploymentId)
    || variables.SHIPYARD_JOB_ID !== String(context.jobId)
    || variables.SHIPYARD_SERVICE_ID !== String(meta.serviceId)
    || variables.SHIPYARD_ACCOUNT_ID !== String(clients.credentials.accountId)
    || variables.SHIPYARD_SOURCE_REVISION !== String(meta.revision)
    || variables.SHIPYARD_DEPLOYMENT_TYPE !== String(meta.deploymentType)
    || variables.SHIPYARD_RESOURCE_SCOPE_HASH !== String(meta.resourceScopeHash)
    || meta.sourceKey !== `shipyard-source/${meta.serviceId}/${meta.deploymentId}.tar.gz`) {
    throw providerFail(403, 'AWS_CODEBUILD_IDENTITY_INVALID', 'AWS build job, account, service, revision, operation, or resource scope does not match the deployment.');
  }
  const sessionPolicy = meta.deploymentType === 's3_cloudfront' ? {
    Version: '2012-10-17', Statement: [
      { Effect: 'Allow', Action: ['s3:ListBucket'], Resource: [`arn:aws:s3:::${meta.artifactBucket}`], Condition: { StringLike: { 's3:prefix': [`${meta.artifactPrefix}*`] } } },
      { Effect: 'Allow', Action: ['s3:GetObject', 's3:DeleteObject'], Resource: [`arn:aws:s3:::${meta.artifactBucket}/${meta.artifactPrefix}*`, `arn:aws:s3:::${meta.artifactBucket}/${meta.sourceKey}`] },
      { Effect: 'Allow', Action: ['s3:PutObject'], Resource: [`arn:aws:s3:::${meta.bucket}/${meta.prefix}*`] },
      ...(meta.distributionId ? [{ Effect: 'Allow', Action: ['cloudfront:CreateInvalidation'], Resource: [`arn:aws:cloudfront::${clients.credentials.accountId}:distribution/${meta.distributionId}`] }] : []),
    ],
  } : {
    Version: '2012-10-17', Statement: [
      { Effect: 'Allow', Action: ['s3:ListBucket'], Resource: [`arn:aws:s3:::${meta.artifactBucket}`], Condition: { StringLike: { 's3:prefix': [`${meta.artifactPrefix}*`] } } },
      { Effect: 'Allow', Action: ['s3:GetObject', 's3:DeleteObject'], Resource: [`arn:aws:s3:::${meta.artifactBucket}/${meta.artifactPrefix}*`, `arn:aws:s3:::${meta.artifactBucket}/${meta.sourceKey}`] },
      { Effect: 'Allow', Action: ['ecr:BatchCheckLayerAvailability','ecr:InitiateLayerUpload','ecr:UploadLayerPart','ecr:CompleteLayerUpload','ecr:PutImage'], Resource: [meta.repositoryArn] },
    ],
  };
  const temp = await assumeAwsRole(clients.credentials, { sessionName: `sy-upload-${meta.deploymentId}`.slice(0, 64), policy: sessionPolicy });
  const sessionCredentials = { accessKeyId: temp.accessKeyId, secretAccessKey: temp.secretAccessKey, sessionToken: temp.sessionToken };
  const config = { region: clients.credentials.region, credentials: sessionCredentials };
  const s3 = new S3Client(config);
  const cloudFront = meta.distributionId ? new CloudFrontClient(config) : null;
  let ecr;
  try {
    const keys = await listArtifactKeys(s3, meta);
    if (meta.deploymentType === 's3_cloudfront') {
      if (!keys.includes(`${meta.artifactPrefix}index.html`)) throw providerFail(400, 'AWS_BUILD_ARTIFACT_INVALID', 'The frontend build did not produce an index.html file.');
      for (const key of keys) {
        if (!key.startsWith(meta.artifactPrefix)) throw providerFail(403, 'AWS_ARTIFACT_SCOPE_INVALID', 'AWS build produced an out-of-scope artifact.');
        const relative = key.slice(meta.artifactPrefix.length);
        if (!relative || relative.split('/').some((part) => part === '..' || part === '.')) throw providerFail(403, 'AWS_ARTIFACT_PATH_INVALID', 'AWS build produced an invalid artifact path.');
        const body = await objectBuffer(s3, meta.artifactBucket, key);
        const ext = relative.slice(relative.lastIndexOf('.')).toLowerCase();
        await s3.send(new PutObjectCommand({ Bucket: meta.bucket, Key: `${meta.prefix}${relative}`, Body: body, ContentType: MIME.get(ext) ?? 'application/octet-stream', CacheControl: relative === 'index.html' ? 'no-cache' : 'public, max-age=31536000, immutable' }));
        body.fill(0);
      }
      if (meta.distributionId) await cloudFront.send(new CreateInvalidationCommand({ DistributionId: meta.distributionId, InvalidationBatch: { CallerReference: String(meta.deploymentId), Paths: { Quantity: 1, Items: ['/*'] } } }));
      return { status: 'healthy', url: meta.url ?? null, meta: { finalizedBuildId: build.id }, finished: true };
    }
    const imageKey = artifactLocation(meta, meta.artifactBucket, 'image.tar').key;
    const imageTar = await objectBuffer(s3, meta.artifactBucket, imageKey);
    ecr = new ECRClient(config);
    const imageTag = String(meta.imageUri).split(':').at(-1);
    await uploadDockerImage(ecr, meta.repositoryName, imageTag, imageTar);
    imageTar.fill(0);
    const { deployAwsImage } = await import('./index.js');
    const deployed = await deployAwsImage(clients, { serviceId: String(meta.serviceId), serviceName: meta.projectName, cfg: meta, resourceScope: { imageUri: meta.imageUri } });
    return { status: deployed.status, url: deployed.url, meta: { ...deployed.meta, finalizedBuildId: build.id,
      serviceConfigPatch: Object.fromEntries(['expressServiceArn','ecsServiceName','ecsServiceArn','taskDefinitionArn','endpointUrl','logGroup','deploymentType'].filter((key) => deployed.meta[key] !== undefined).map((key) => [key, deployed.meta[key]])) }, finished: false };
  } finally {
    s3.destroy(); ecr?.destroy(); cloudFront?.destroy();
    temp.accessKeyId = ''; temp.secretAccessKey = ''; temp.sessionToken = '';
    sessionCredentials.accessKeyId = ''; sessionCredentials.secretAccessKey = ''; sessionCredentials.sessionToken = '';
    config.credentials = undefined;
  }
}

export async function finalizeAwsCodeBuild(clients, input) {
  const key = String(input.build?.id ?? '');
  if (finalizing.has(key)) return finalizing.get(key);
  const promise = finalizeAwsCodeBuildOnce(clients, input).finally(() => finalizing.delete(key));
  finalizing.set(key, promise);
  return promise;
}

export async function cleanupAwsBuildArtifacts(clients, context = {}) {
  const meta = context.awsMeta ?? {};
  if (!meta.artifactBucket || !meta.sourceKey
    || !String(meta.artifactPrefix ?? '').startsWith(`shipyard-artifacts/${meta.serviceId}/`)) return false;
  const policy = { Version: '2012-10-17', Statement: [
    { Effect: 'Allow', Action: ['s3:ListBucket'], Resource: [`arn:aws:s3:::${meta.artifactBucket}`], Condition: { StringLike: { 's3:prefix': [`${meta.artifactPrefix}*`] } } },
    { Effect: 'Allow', Action: ['s3:DeleteObject'], Resource: [`arn:aws:s3:::${meta.artifactBucket}/${meta.artifactPrefix}*`, `arn:aws:s3:::${meta.artifactBucket}/${meta.sourceKey}`] },
  ] };
  const temp = await assumeAwsRole(clients.credentials, { sessionName: `sy-clean-${meta.deploymentId}`.slice(0, 64), policy });
  const sessionCredentials = { accessKeyId: temp.accessKeyId, secretAccessKey: temp.secretAccessKey, sessionToken: temp.sessionToken };
  const s3 = new S3Client({ region: clients.credentials.region, credentials: sessionCredentials });
  try {
    const keys = await listArtifactKeys(s3, meta);
    const objects = [...keys, meta.sourceKey].map((Key) => ({ Key }));
    if (objects.length) await s3.send(new DeleteObjectsCommand({ Bucket: meta.artifactBucket, Delete: { Objects: objects } }));
    return true;
  } finally {
    s3.destroy();
    temp.accessKeyId = ''; temp.secretAccessKey = ''; temp.sessionToken = '';
    sessionCredentials.accessKeyId = ''; sessionCredentials.secretAccessKey = ''; sessionCredentials.sessionToken = '';
  }
}
