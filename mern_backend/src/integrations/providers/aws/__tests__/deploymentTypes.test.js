import test from 'node:test';
import assert from 'node:assert/strict';
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: 'postgresql://test:test@localhost:5432/testdb',
  FRONTEND_URL: 'http://localhost:5173', GITHUB_CLIENT_ID: 'test-client',
  GITHUB_CLIENT_SECRET: 'test-secret', GITHUB_CALLBACK_URL: 'http://localhost:3001/callback',
  JWT_SECRET: 'test-jwt-secret-that-is-at-least-32-characters-long', TOKEN_ENCRYPTION_KEY: 'test-encryption-key',
});
const { deploymentType } = await import('../deployments/index.js');

test('AWS deployment type matrix is restricted by service type', () => {
  assert.equal(deploymentType('frontend', { deploymentType: 's3_cloudfront' }), 's3_cloudfront');
  assert.equal(deploymentType('frontend', { deploymentType: 'amplify' }), 'amplify');
  assert.equal(deploymentType('backend', { deploymentType: 'ecs_express' }), 'ecs_express');
  assert.equal(deploymentType('backend', { deploymentType: 'ecs_fargate' }), 'ecs_fargate');
  assert.throws(() => deploymentType('frontend', { deploymentType: 'ecs_fargate' }), { code: 'AWS_DEPLOYMENT_TYPE_INVALID' });
  assert.throws(() => deploymentType('backend', { deploymentType: 'amplify' }), { code: 'AWS_DEPLOYMENT_TYPE_INVALID' });
});
