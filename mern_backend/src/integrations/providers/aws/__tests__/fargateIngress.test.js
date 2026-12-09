import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureFargateIngress, ensureTaskSecurityIngress, validateFargateNetworkConfig } from '../deployments/fargateIngress.js';

const networkConfig = { vpcId: 'vpc-1', albSubnetIds: ['subnet-a', 'subnet-b'], albSecurityGroupIds: ['sg-alb'], taskSubnetIds: ['subnet-private-a'], taskSecurityGroupIds: ['sg-task'] };

test('Fargate ingress creates tagged load balancer, target group, and listener in configured network', async () => {
  const calls = [];
  const elbv2 = { send: async (command) => {
    calls.push(command);
    if (command.constructor.name === 'DescribeLoadBalancersCommand') return { LoadBalancers: [] };
    if (command.constructor.name === 'CreateLoadBalancerCommand') return { LoadBalancers: [{ LoadBalancerArn: 'arn:alb:service-1', DNSName: 'service.example.aws' }] };
    if (command.constructor.name === 'DescribeTargetGroupsCommand') return { TargetGroups: [] };
    if (command.constructor.name === 'CreateTargetGroupCommand') return { TargetGroups: [{ TargetGroupArn: 'arn:tg:service-1' }] };
    if (command.constructor.name === 'DescribeListenersCommand') return { Listeners: [] };
    if (command.constructor.name === 'CreateListenerCommand') return { Listeners: [{ ListenerArn: 'arn:listener:service-1' }] };
    return {};
  } };
  const persisted = [];
  const result = await ensureFargateIngress(elbv2, {
    serviceId: 'service-1', cfg: { ...networkConfig, port: 8080 },
    onResource: async (resource) => persisted.push(resource),
  });
  assert.equal(result.targetGroupArn, 'arn:tg:service-1');
  assert.equal(result.endpointUrl, 'http://service.example.aws');
  assert.deepEqual(calls.map((command) => command.constructor.name), [
    'DescribeLoadBalancersCommand', 'CreateLoadBalancerCommand', 'DescribeTargetGroupsCommand',
    'CreateTargetGroupCommand', 'DescribeListenersCommand', 'CreateListenerCommand', 'AddTagsCommand',
  ]);
  assert.equal(calls[1].input.Scheme, 'internet-facing');
  assert.equal(calls[3].input.TargetType, 'ip');
  assert.equal(calls[3].input.HealthCheckPath, '/');
  assert.equal(persisted[0].managedLoadBalancerArn, 'arn:alb:service-1');
  assert.equal(persisted[1].managedTargetGroupArn, 'arn:tg:service-1');
});

test('Fargate does not create or claim user-supplied target groups', async () => {
  const elbv2 = { send: async () => { throw new Error('unexpected AWS request'); } };
  const result = await ensureFargateIngress(elbv2, { serviceId: 'service-1', cfg: { ...networkConfig, targetGroupArn: 'arn:shared:tg', endpointUrl: 'https://apps.example.com' } });
  assert.deepEqual(result, { targetGroupArn: 'arn:shared:tg', endpointUrl: 'https://apps.example.com' });
});

test('Fargate ingress redirects HTTP to HTTPS when an ACM certificate is configured', async () => {
  const listeners = [];
  const elbv2 = { send: async (command) => {
    if (command.constructor.name === 'DescribeLoadBalancersCommand') return { LoadBalancers: [] };
    if (command.constructor.name === 'CreateLoadBalancerCommand') return { LoadBalancers: [{ LoadBalancerArn: 'arn:alb:secure', DNSName: 'secure.example.aws' }] };
    if (command.constructor.name === 'DescribeTargetGroupsCommand') return { TargetGroups: [] };
    if (command.constructor.name === 'CreateTargetGroupCommand') return { TargetGroups: [{ TargetGroupArn: 'arn:tg:secure' }] };
    if (command.constructor.name === 'DescribeListenersCommand') return { Listeners: listeners };
    if (command.constructor.name === 'CreateListenerCommand') {
      listeners.push({ ...command.input, ListenerArn: `arn:listener:${command.input.Port}` });
      return { Listeners: [listeners.at(-1)] };
    }
    return {};
  } };
  const result = await ensureFargateIngress(elbv2, { serviceId: 'secure', cfg: {
    ...networkConfig, certificateArn: 'arn:acm:cert',
  } });
  assert.equal(result.endpointUrl, 'https://secure.example.aws');
  assert.deepEqual(listeners[0].DefaultActions[0].RedirectConfig, { Protocol: 'HTTPS', Port: '443', StatusCode: 'HTTP_301' });
  assert.equal(listeners[1].Protocol, 'HTTPS');
  assert.equal(listeners[1].Certificates[0].CertificateArn, 'arn:acm:cert');
});

for (const [label, tags] of [['untagged', []], ['foreign-owned', [{ Key: 'shipyard:service-id', Value: 'other-service' }]]]) {
  test(`Fargate refuses to modify an existing ${label} listener`, async () => {
    const calls = [];
    const elbv2 = { send: async (command) => {
      calls.push(command);
      if (command.constructor.name === 'DescribeLoadBalancersCommand') return { LoadBalancers: [{ LoadBalancerArn: 'alb-1', DNSName: 'apps.example.aws' }] };
      if (command.constructor.name === 'DescribeTargetGroupsCommand') return { TargetGroups: [{ TargetGroupArn: 'tg-1' }] };
      if (command.constructor.name === 'DescribeListenersCommand') return { Listeners: [{ ListenerArn: 'listener-1', Port: 80, Protocol: 'HTTP', DefaultActions: [{ Type: 'forward', TargetGroupArn: 'old-tg' }] }] };
      if (command.constructor.name === 'DescribeTagsCommand') return { TagDescriptions: [{ Tags: command.input.ResourceArns[0] === 'listener-1' ? tags : [{ Key: 'shipyard:service-id', Value: 'service-1' }] }] };
      return {};
    } };
    await assert.rejects(() => ensureFargateIngress(elbv2, { serviceId: 'service-1', cfg: {
      ...networkConfig, managedLoadBalancerArn: 'alb-1', managedTargetGroupArn: 'tg-1', targetGroupArn: 'tg-1',
    } }), { code: 'AWS_RESOURCE_NOT_OWNED' });
    assert.equal(calls.some((command) => ['AddTagsCommand', 'ModifyListenerCommand'].includes(command.constructor.name)), false);
  });
}

test('Fargate creates only a task-port ingress rule from the ALB security group', async () => {
  const calls = [];
  const ec2 = { send: async (command) => {
    calls.push(command);
    if (command.constructor.name === 'DescribeSecurityGroupsCommand') return { SecurityGroups: [
      { GroupId: 'sg-alb', VpcId: 'vpc-1', IpPermissions: [] },
      { GroupId: 'sg-task', VpcId: 'vpc-1', IpPermissions: [] },
    ] };
    return {};
  } };
  await ensureTaskSecurityIngress(ec2, networkConfig, 8080);
  const authorize = calls.find((command) => command.constructor.name === 'AuthorizeSecurityGroupIngressCommand');
  assert.equal(authorize.input.GroupId, 'sg-task');
  assert.deepEqual(authorize.input.IpPermissions[0], {
    IpProtocol: 'tcp', FromPort: 8080, ToPort: 8080, UserIdGroupPairs: [{ GroupId: 'sg-alb' }],
  });
});

test('Fargate rejects broad task-port ingress and overlapping subnet or security-group sets', async () => {
  const ec2 = { send: async (command) => {
    if (command.constructor.name === 'DescribeSecurityGroupsCommand') return { SecurityGroups: [
      { GroupId: 'sg-alb', VpcId: 'vpc-1' },
      { GroupId: 'sg-task', VpcId: 'vpc-1', IpPermissions: [{ IpProtocol: 'tcp', FromPort: 1, ToPort: 65535, IpRanges: [{ CidrIp: '0.0.0.0/0' }] }] },
    ] };
    throw new Error('Must not modify a broad rule');
  } };
  await assert.rejects(() => ensureTaskSecurityIngress(ec2, networkConfig, 8080), { code: 'AWS_FARGATE_TASK_INGRESS_TOO_BROAD' });
  assert.throws(() => validateFargateNetworkConfig({ ...networkConfig, taskSubnetIds: ['subnet-a'] }), { code: 'AWS_FARGATE_SUBNETS_NOT_SEPARATED' });
  assert.throws(() => validateFargateNetworkConfig({ ...networkConfig, taskSecurityGroupIds: ['sg-alb'] }), { code: 'AWS_FARGATE_SECURITY_GROUPS_NOT_SEPARATED' });
});

for (const [label, permission] of [
  ['all-protocol', { IpProtocol: '-1', UserIdGroupPairs: [{ GroupId: 'sg-alb' }] }],
  ['wide TCP port range', { IpProtocol: 'tcp', FromPort: 1, ToPort: 65535, UserIdGroupPairs: [{ GroupId: 'sg-alb' }] }],
]) {
  test(`Fargate rejects an existing ${label} ingress rule without changing it`, async () => {
    const calls = [];
    const ec2 = { send: async (command) => {
      calls.push(command);
      if (command.constructor.name === 'DescribeSecurityGroupsCommand') return { SecurityGroups: [
        { GroupId: 'sg-alb', VpcId: 'vpc-1', IpPermissions: [] },
        { GroupId: 'sg-task', VpcId: 'vpc-1', IpPermissions: [permission] },
      ] };
      return {};
    } };
    await assert.rejects(() => ensureTaskSecurityIngress(ec2, networkConfig, 8080), { code: 'AWS_FARGATE_TASK_INGRESS_TOO_BROAD' });
    assert.equal(calls.some((command) => command.constructor.name === 'AuthorizeSecurityGroupIngressCommand'), false);
  });
}
