import {
  BatchGetBuildsCommand, BatchGetProjectsCommand, CreateProjectCommand,
  StartBuildCommand, StopBuildCommand,
} from '@aws-sdk/client-codebuild';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { providerFail } from '../../../core/shared/errors.js';

const safe = (value) => String(value).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 48);

export function awsBuildProjectName(serviceId) {
  return `shipyard-${safe(serviceId)}-build`;
}

export function awsCodeBuildLogGroup(serviceId) {
  return `/shipyard/codebuild/${safe(serviceId)}`;
}

export function awsBuildSpec() {
  // Only this trusted wrapper runs in the CodeBuild environment. User commands
  // run in a nested container with an explicit public-only env file and source
  // and output mounts. In particular, no AWS credential variables, credential
  // files, Docker socket, GitHub token, or runtime secret is passed to it.
  return `version: 0.2
phases:
  build:
    commands:
      - |
        set -eu
        mkdir -p "$CODEBUILD_SRC_DIR/shipyard-output" /tmp/shipyard-source
        aws s3 cp "s3://$SHIPYARD_ARTIFACT_BUCKET/$SHIPYARD_SOURCE_KEY" /tmp/shipyard-source/source.tar.gz --only-show-errors
        tar -xzf /tmp/shipyard-source/source.tar.gz --strip-components=1 -C /tmp/shipyard-source
        python3 - <<'PY'
        import json, os, shlex, subprocess
        if os.environ['SHIPYARD_OPERATION'] == 'frontend':
            public_env = json.loads(os.environ['SHIPYARD_PUBLIC_ENV_JSON'])
            root = os.environ['SHIPYARD_ROOT_DIRECTORY'] or '.'
            output = shlex.quote(os.environ['SHIPYARD_OUTPUT_DIRECTORY'])
            command = f"{os.environ['SHIPYARD_INSTALL_COMMAND']} && {os.environ['SHIPYARD_BUILD_COMMAND']} && cp -a {output}/. /artifact/"
            args = ['docker', 'run', '--rm', '--network', 'bridge', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges']
            for name, value in public_env.items():
                args.extend(['--env', f'{name}={value}'])
            args.extend(['-v', '/tmp/shipyard-source:/workspace', '-v', os.environ['CODEBUILD_SRC_DIR'] + '/shipyard-output:/artifact', '-w', '/workspace/' + root, 'node:20-alpine', 'sh', '-lc', command])
            subprocess.run(args, check=True)
        else:
            image = 'shipyard-image:' + os.environ['SHIPYARD_JOB_TAG']
            subprocess.run(['docker', 'build', '--tag', image, '/tmp/shipyard-source/' + (os.environ['SHIPYARD_ROOT_DIRECTORY'] or '.')], check=True)
            subprocess.run(['docker', 'save', image, '-o', os.environ['CODEBUILD_SRC_DIR'] + '/shipyard-output/image.tar'], check=True)
        PY
artifacts:
  base-directory: shipyard-output
  files:
    - '**/*'
  discard-paths: no
`;
}

export async function ensureAwsBuildProject(codebuild, { serviceId, bucket, roleArn, region }) {
  if (!roleArn || !/^arn:aws:iam::\d{12}:role\//.test(roleArn)) {
    throw providerFail(400, 'AWS_CODEBUILD_ROLE_REQUIRED', 'Configure a CodeBuild service role ARN for AWS source builds.');
  }
  const projectName = awsBuildProjectName(serviceId);
  const found = await codebuild.send(new BatchGetProjectsCommand({ names: [projectName] }));
  const project = found.projects?.[0];
  if (project) {
    if (project.serviceRole !== roleArn || project.source?.type !== 'NO_SOURCE'
      || !project.tags?.some((tag) => tag.key === 'shipyard:service-id' && tag.value === String(serviceId))) {
      throw providerFail(409, 'AWS_CODEBUILD_PROJECT_NOT_OWNED', 'The CodeBuild project exists but is not owned by this SHIPYARD service.');
    }
    return projectName;
  }
  await codebuild.send(new CreateProjectCommand({
    name: projectName,
    description: `SHIPYARD build project for service ${serviceId}`,
    serviceRole: roleArn,
    source: { type: 'NO_SOURCE', buildspec: 'version: 0.2\nphases:\n  build:\n    commands:\n      - echo ready\n' },
    artifacts: { type: 'S3', location: bucket, path: `shipyard-artifacts/${safe(serviceId)}`, name: 'artifact', packaging: 'NONE', namespaceType: 'NONE', overrideArtifactName: false },
    environment: { type: 'LINUX_CONTAINER', computeType: 'BUILD_GENERAL1_MEDIUM', image: 'aws/codebuild/standard:7.0', imagePullCredentialsType: 'CODEBUILD', privilegedMode: true, environmentVariables: [] },
    timeoutInMinutes: 60,
    queuedTimeoutInMinutes: 30,
    logsConfig: { cloudWatchLogs: { status: 'ENABLED', groupName: awsCodeBuildLogGroup(serviceId), streamName: 'build' } },
    tags: [{ key: 'shipyard:managed', value: 'true' }, { key: 'shipyard:service-id', value: String(serviceId) }],
  }));
  return projectName;
}

export async function startAwsBuild(clients, { projectName, jobId, serviceId, accountId, revision, resourceScopeHash, bucket, sourceKey, artifactPath, deploymentId, operation, region, build = {}, publicEnv = {}, sourceArchive }) {
  if (!sourceArchive) throw providerFail(400, 'AWS_SOURCE_REQUIRED', 'AWS source archive is required to start a build.');
  const root = String(build.root_directory || '.').replace(/^\/+|\/+$/g, '');
  if (root.split('/').some((part) => part === '..') || root.includes('\\')) throw providerFail(400, 'AWS_BUILD_ROOT_INVALID', 'AWS build root directory is invalid.');
  const outputDirectory = String(build.output_directory || 'dist').replace(/^\/+|\/+$/g, '');
  if (!outputDirectory || outputDirectory.split('/').some((part) => part === '..') || outputDirectory.includes('\\')) throw providerFail(400, 'AWS_BUILD_OUTPUT_INVALID', 'AWS build output directory is invalid.');
  if (sourceKey !== `shipyard-source/${serviceId}/${deploymentId}.tar.gz` || artifactPath !== `shipyard-artifacts/${serviceId}/${deploymentId}`) throw providerFail(403, 'AWS_BUILD_SCOPE_INVALID', 'AWS build source or artifact path is outside the deployment scope.');
  if (!jobId || !accountId || !revision || !/^[a-f0-9]{64}$/.test(String(resourceScopeHash))) throw providerFail(400, 'AWS_BUILD_IDENTITY_REQUIRED', 'AWS build identity is incomplete.');
  const envValues = {
    SHIPYARD_ARTIFACT_BUCKET: bucket,
    SHIPYARD_SOURCE_KEY: sourceKey,
    SHIPYARD_OPERATION: operation === 's3_cloudfront' ? 'frontend' : 'backend',
    SHIPYARD_ROOT_DIRECTORY: root || '.',
    SHIPYARD_OUTPUT_DIRECTORY: outputDirectory,
    SHIPYARD_INSTALL_COMMAND: String(build.install_command || 'npm ci'),
    SHIPYARD_BUILD_COMMAND: String(build.build_command || 'npm run build'),
    SHIPYARD_PUBLIC_ENV_JSON: JSON.stringify(Object.fromEntries(Object.entries(publicEnv).map(([key, value]) => [key, String(value)]))),
    SHIPYARD_JOB_TAG: String(deploymentId).replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 96),
    SHIPYARD_DEPLOYMENT_ID: String(deploymentId),
    SHIPYARD_JOB_ID: String(jobId),
    SHIPYARD_SERVICE_ID: String(serviceId),
    SHIPYARD_ACCOUNT_ID: String(accountId),
    SHIPYARD_SOURCE_REVISION: String(revision),
    SHIPYARD_RESOURCE_SCOPE_HASH: resourceScopeHash,
    SHIPYARD_DEPLOYMENT_TYPE: String(operation),
    AWS_DEFAULT_REGION: region,
  };
  await clients.s3.send(new PutObjectCommand({ Bucket: bucket, Key: sourceKey, Body: sourceArchive, ContentType: 'application/gzip', ServerSideEncryption: 'AES256' }));
  let result;
  try {
    result = await clients.codebuild.send(new StartBuildCommand({
      projectName,
      buildspecOverride: awsBuildSpec(),
      sourceTypeOverride: 'NO_SOURCE',
      artifactsOverride: { type: 'S3', location: bucket, path: artifactPath, name: 'artifact', packaging: 'NONE', namespaceType: 'NONE', overrideArtifactName: false },
      environmentVariablesOverride: Object.entries(envValues).map(([name, value]) => ({ name, value: String(value), type: 'PLAINTEXT' })),
    }));
  } catch (error) {
    await clients.s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: sourceKey })).catch(() => {});
    throw error;
  }
  const started = result.build;
  if (!started?.id) throw providerFail(502, 'AWS_CODEBUILD_START_FAILED', 'CodeBuild did not return a build id.');
  return { providerDeploymentId: started.id, status: 'building', url: null, meta: { codeBuildProjectName: projectName, codeBuildBuildId: started.id, artifactBucket: bucket, artifactPath, sourceKey, deploymentId: String(deploymentId), operation, region } };
}

export async function getAwsBuild(codebuild, buildId) {
  const result = await codebuild.send(new BatchGetBuildsCommand({ ids: [buildId] }));
  if (result.buildsNotFound?.length || !result.builds?.[0]) throw providerFail(404, 'AWS_CODEBUILD_NOT_FOUND', 'The AWS build no longer exists.');
  return result.builds[0];
}

export async function stopAwsBuild(codebuild, buildId) {
  await codebuild.send(new StopBuildCommand({ id: buildId })).catch((error) => {
    if (!['ResourceNotFoundException', 'InvalidInputException'].includes(error.name)) throw error;
  });
}
