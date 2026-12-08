import { AmplifyClient } from '@aws-sdk/client-amplify';
import { CloudFrontClient } from '@aws-sdk/client-cloudfront';
import { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs';
import { CodeBuildClient } from '@aws-sdk/client-codebuild';
import { ECRClient } from '@aws-sdk/client-ecr';
import { ECSClient } from '@aws-sdk/client-ecs';
import { EC2Client } from '@aws-sdk/client-ec2';
import { ElasticLoadBalancingV2Client } from '@aws-sdk/client-elastic-load-balancing-v2';
import { S3Client } from '@aws-sdk/client-s3';
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { STSClient } from '@aws-sdk/client-sts';
import { createAwsCredentialsProvider, parseAwsCredentials } from '../auth/credentials.js';

export function createAwsClients(credentialsRef, credentialOptions = {}, accountId = null) {
  const credentials = parseAwsCredentials(credentialsRef);
  credentials.accountId = accountId ?? credentials.roleArn.split(':')[4];
  const provider = createAwsCredentialsProvider(credentials, credentialOptions);
  const config = { region: credentials.region, credentials: provider };
  return {
    credentials,
    sts: new STSClient(config),
    s3: new S3Client(config),
    cloudFront: new CloudFrontClient(config),
    amplify: new AmplifyClient(config),
    ecr: new ECRClient(config),
    ecs: new ECSClient(config),
    ec2: new EC2Client(config),
    elbv2: new ElasticLoadBalancingV2Client(config),
    logs: new CloudWatchLogsClient(config),
    codebuild: new CodeBuildClient(config),
    secrets: new SecretsManagerClient(config),
    clearTemporaryCredentials() { provider.clear?.(); },
    close() {
      provider.clear?.();
      for (const client of [this.sts, this.s3, this.cloudFront, this.amplify, this.ecr, this.ecs, this.ec2, this.elbv2, this.logs, this.secrets, this.codebuild]) {
        client.destroy();
      }
      credentials.accessKeyId = '';
      credentials.secretAccessKey = '';
      credentials.sessionToken = '';
    },
  };
}
