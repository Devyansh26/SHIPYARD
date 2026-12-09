import {
  AddTagsCommand, CreateListenerCommand, CreateLoadBalancerCommand, ModifyListenerCommand,
  CreateTargetGroupCommand, DescribeListenersCommand, DescribeLoadBalancersCommand,
  DescribeTagsCommand, DescribeTargetGroupsCommand,
} from '@aws-sdk/client-elastic-load-balancing-v2';
import { AuthorizeSecurityGroupIngressCommand, DescribeSecurityGroupsCommand } from '@aws-sdk/client-ec2';
import { providerFail } from '../../../core/shared/errors.js';

const safe = (value) => String(value).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 20);
const tagsFor = (serviceId) => [{ Key: 'shipyard:managed', Value: 'true' }, { Key: 'shipyard:service-id', Value: String(serviceId) }];
const owns = (tags, serviceId) => (tags ?? []).some((tag) => tag.Key === 'shipyard:service-id' && tag.Value === String(serviceId));

export function validateFargateNetworkConfig(cfg = {}) {
  const managedIngress = !(cfg.targetGroupArn && !cfg.managedTargetGroupArn);
  if (!cfg.vpcId || !Array.isArray(cfg.taskSubnetIds) || cfg.taskSubnetIds.length === 0
    || !Array.isArray(cfg.taskSecurityGroupIds) || cfg.taskSecurityGroupIds.length === 0
    || !Array.isArray(cfg.albSecurityGroupIds) || cfg.albSecurityGroupIds.length === 0
    || (managedIngress && (!Array.isArray(cfg.albSubnetIds) || cfg.albSubnetIds.length < 2))) {
    throw providerFail(400, 'AWS_FARGATE_NETWORK_CONFIGURATION_REQUIRED', 'Fargate requires a VPC, task subnets and security groups, ALB security groups, and two public ALB subnets when SHIPYARD creates ingress.');
  }
  if (new Set(cfg.taskSubnetIds).size !== cfg.taskSubnetIds.length
    || (cfg.albSubnetIds && new Set(cfg.albSubnetIds).size !== cfg.albSubnetIds.length)) {
    throw providerFail(400, 'AWS_FARGATE_SUBNETS_INVALID', 'Fargate subnet IDs must be unique.');
  }
  if ((cfg.albSubnetIds ?? []).some((id) => cfg.taskSubnetIds.includes(id))) {
    throw providerFail(400, 'AWS_FARGATE_SUBNETS_NOT_SEPARATED', 'Use separate public ALB subnets and task subnets; private task subnets are recommended.');
  }
  if (cfg.taskSecurityGroupIds.some((id) => cfg.albSecurityGroupIds.includes(id))) {
    throw providerFail(400, 'AWS_FARGATE_SECURITY_GROUPS_NOT_SEPARATED', 'Use separate ALB and ECS task security groups.');
  }
}

function permissionCoversPort(permission, port) {
  if (permission.IpProtocol === '-1') return true;
  return permission.IpProtocol === 'tcp' && Number(permission.FromPort) <= port && Number(permission.ToPort) >= port;
}

function isExactAlbPortRule(permission, port, albSecurityGroupIds) {
  return permission.IpProtocol === 'tcp'
    && Number(permission.FromPort) === port
    && Number(permission.ToPort) === port
    && isOnlyFromAlbSecurityGroups(permission, albSecurityGroupIds);
}

function isOnlyFromAlbSecurityGroups(permission, albSecurityGroupIds) {
  const sources = permission.UserIdGroupPairs ?? [];
  return sources.length > 0
    && sources.every((source) => albSecurityGroupIds.includes(source.GroupId))
    && !(permission.IpRanges?.length || permission.Ipv6Ranges?.length || permission.PrefixListIds?.length);
}

/** Add only a port-specific ALB-to-task rule; never remove or widen user-owned rules. */
export async function ensureTaskSecurityIngress(ec2, cfg, port) {
  validateFargateNetworkConfig(cfg);
  const groupIds = [...new Set([...cfg.albSecurityGroupIds, ...cfg.taskSecurityGroupIds])];
  const response = await ec2.send(new DescribeSecurityGroupsCommand({ GroupIds: groupIds }));
  const groups = new Map((response.SecurityGroups ?? []).map((group) => [group.GroupId, group]));
  if (groups.size !== groupIds.length || [...groups.values()].some((group) => group.VpcId !== cfg.vpcId)) {
    throw providerFail(400, 'AWS_FARGATE_SECURITY_GROUP_VPC_MISMATCH', 'All ALB and task security groups must exist in the configured VPC.');
  }
  for (const groupId of cfg.taskSecurityGroupIds) {
    const existing = groups.get(groupId).IpPermissions ?? [];
    for (const permission of existing) {
      if (permissionCoversPort(permission, port) && !isExactAlbPortRule(permission, port, cfg.albSecurityGroupIds)) {
        throw providerFail(409, 'AWS_FARGATE_TASK_INGRESS_TOO_BROAD', `Task security group ${groupId} has an inbound rule for port ${port} that is not limited to the ALB security groups.`);
      }
    }
    const allowed = new Set(existing.filter((permission) => isExactAlbPortRule(permission, port, cfg.albSecurityGroupIds))
      .flatMap((permission) => (permission.UserIdGroupPairs ?? []).map((source) => source.GroupId)));
    const missing = cfg.albSecurityGroupIds.filter((albGroupId) => !allowed.has(albGroupId));
    if (missing.length) await ec2.send(new AuthorizeSecurityGroupIngressCommand({
      GroupId: groupId,
      IpPermissions: [{ IpProtocol: 'tcp', FromPort: port, ToPort: port, UserIdGroupPairs: missing.map((GroupId) => ({ GroupId })) }],
    })).catch((error) => { if (error.name !== 'InvalidPermission.Duplicate') throw error; });
  }
}

async function assertOwned(elbv2, resourceArn, serviceId) {
  const result = await elbv2.send(new DescribeTagsCommand({ ResourceArns: [resourceArn] }));
  if (!owns(result.TagDescriptions?.[0]?.Tags, serviceId)) throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', 'Fargate ingress resource is not owned by this SHIPYARD service.');
}

async function ensureListener(elbv2, loadBalancerArn, port, protocol, targetGroupArn, serviceId, certificateArn, redirectHttps = false) {
  const defaultActions = redirectHttps
    ? [{ Type: 'redirect', RedirectConfig: { Protocol: 'HTTPS', Port: '443', StatusCode: 'HTTP_301' } }]
    : [{ Type: 'forward', TargetGroupArn: targetGroupArn }];
  const result = await elbv2.send(new DescribeListenersCommand({ LoadBalancerArn: loadBalancerArn }));
  const existing = result.Listeners?.find((listener) => listener.Port === port);
  if (existing) {
    if (existing.Protocol !== protocol) throw providerFail(409, 'AWS_LISTENER_CONFLICT', `The load balancer already has an incompatible listener on port ${port}.`);
    const tagResult = await elbv2.send(new DescribeTagsCommand({ ResourceArns: [existing.ListenerArn] }));
    const tags = tagResult.TagDescriptions?.[0]?.Tags ?? [];
    const ownerTag = tags.find((tag) => tag.Key === 'shipyard:service-id');
    if (!ownerTag || ownerTag.Value !== String(serviceId)) throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', 'Fargate listener is untagged or owned by another resource; SHIPYARD will not modify it.');
    const actionMatches = existing.DefaultActions?.some((action) => redirectHttps
      ? action.Type === 'redirect' && action.RedirectConfig?.Protocol === 'HTTPS' && action.RedirectConfig?.Port === '443'
      : action.Type === 'forward' && action.TargetGroupArn === targetGroupArn);
    const certificateMatches = protocol !== 'HTTPS' || existing.Certificates?.some((certificate) => certificate.CertificateArn === certificateArn);
    if (!actionMatches || !certificateMatches) await elbv2.send(new ModifyListenerCommand({
      ListenerArn: existing.ListenerArn, DefaultActions: defaultActions,
      ...(protocol === 'HTTPS' && certificateArn ? { Certificates: [{ CertificateArn: certificateArn }], SslPolicy: 'ELBSecurityPolicy-TLS13-1-2-2021-06' } : {}),
    }));
    return existing.ListenerArn;
  }
  const created = await elbv2.send(new CreateListenerCommand({
    LoadBalancerArn: loadBalancerArn,
    Port: port,
    Protocol: protocol,
    ...(certificateArn ? { Certificates: [{ CertificateArn: certificateArn }], SslPolicy: 'ELBSecurityPolicy-TLS13-1-2-2021-06' } : {}),
    DefaultActions: defaultActions,
  }));
  const listenerArn = created.Listeners?.[0]?.ListenerArn;
  if (!listenerArn) throw providerFail(502, 'AWS_LISTENER_CREATE_FAILED', 'AWS did not return a Fargate listener ARN.');
  await elbv2.send(new AddTagsCommand({ ResourceArns: [listenerArn], Tags: tagsFor(serviceId) }));
  return listenerArn;
}

/** Creates only service-owned ALB resources; VPC, subnets and security groups remain user-owned. */
export async function ensureFargateIngress(elbv2, { serviceId, cfg, onResource }) {
  validateFargateNetworkConfig(cfg);
  if (cfg.targetGroupArn && !cfg.managedTargetGroupArn) {
    return { targetGroupArn: cfg.targetGroupArn, endpointUrl: cfg.endpointUrl ?? null };
  }
  const name = `shipyard-${safe(serviceId)}`.slice(0, 32);
  let loadBalancerArn = cfg.managedLoadBalancerArn;
  let dnsName = cfg.loadBalancerDnsName;
  if (loadBalancerArn) {
    const found = await elbv2.send(new DescribeLoadBalancersCommand({ LoadBalancerArns: [loadBalancerArn] }));
    if (!found.LoadBalancers?.[0]) throw providerFail(404, 'AWS_LOAD_BALANCER_NOT_FOUND', 'The configured SHIPYARD load balancer no longer exists.');
    await assertOwned(elbv2, loadBalancerArn, serviceId);
  } else {
    const existing = await elbv2.send(new DescribeLoadBalancersCommand({ Names: [name] })).catch((error) => {
      if (error.name === 'LoadBalancerNotFound') return { LoadBalancers: [] };
      throw error;
    });
    let loadBalancer = existing.LoadBalancers?.[0];
    if (loadBalancer) await assertOwned(elbv2, loadBalancer.LoadBalancerArn, serviceId);
    else {
      const created = await elbv2.send(new CreateLoadBalancerCommand({ Name: name, Scheme: 'internet-facing', Type: 'application', IpAddressType: 'ipv4', Subnets: cfg.albSubnetIds, SecurityGroups: cfg.albSecurityGroupIds, Tags: tagsFor(serviceId) }));
      loadBalancer = created.LoadBalancers?.[0];
    }
    loadBalancerArn = loadBalancer?.LoadBalancerArn;
    dnsName = loadBalancer?.DNSName;
    if (!loadBalancerArn || !dnsName) throw providerFail(502, 'AWS_LOAD_BALANCER_CREATE_FAILED', 'AWS did not return the Fargate load balancer details.');
    await onResource?.({ managedLoadBalancerArn: loadBalancerArn, loadBalancerDnsName: dnsName });
  }

  const port = Number(cfg.port ?? 3000);
  let targetGroupArn = cfg.managedTargetGroupArn;
  if (targetGroupArn) {
    const found = await elbv2.send(new DescribeTargetGroupsCommand({ TargetGroupArns: [targetGroupArn] }));
    if (!found.TargetGroups?.[0]) throw providerFail(404, 'AWS_TARGET_GROUP_NOT_FOUND', 'The configured SHIPYARD target group no longer exists.');
    await assertOwned(elbv2, targetGroupArn, serviceId);
  } else {
    const existing = await elbv2.send(new DescribeTargetGroupsCommand({ Names: [name] })).catch((error) => {
      if (error.name === 'TargetGroupNotFound') return { TargetGroups: [] };
      throw error;
    });
    let targetGroup = existing.TargetGroups?.[0];
    if (targetGroup) await assertOwned(elbv2, targetGroup.TargetGroupArn, serviceId);
    else {
      const created = await elbv2.send(new CreateTargetGroupCommand({ Name: name, Protocol: 'HTTP', Port: port, VpcId: cfg.vpcId, TargetType: 'ip', HealthCheckProtocol: 'HTTP', HealthCheckPath: cfg.healthCheckPath || '/', Tags: tagsFor(serviceId) }));
      targetGroup = created.TargetGroups?.[0];
    }
    targetGroupArn = targetGroup?.TargetGroupArn;
    if (!targetGroupArn) throw providerFail(502, 'AWS_TARGET_GROUP_CREATE_FAILED', 'AWS did not return the Fargate target group ARN.');
    await onResource?.({ managedTargetGroupArn: targetGroupArn, targetGroupArn });
  }

  const listenerArns = [...(cfg.managedListenerArns ?? [])];
  if (cfg.certificateArn) {
    const http = await ensureListener(elbv2, loadBalancerArn, 80, 'HTTP', targetGroupArn, serviceId, null, true);
    const https = await ensureListener(elbv2, loadBalancerArn, 443, 'HTTPS', targetGroupArn, serviceId, cfg.certificateArn);
    listenerArns.splice(0, listenerArns.length, http, https);
  } else {
    const http = await ensureListener(elbv2, loadBalancerArn, 80, 'HTTP', targetGroupArn, serviceId, null);
    listenerArns.splice(0, listenerArns.length, http);
  }
  await onResource?.({ managedListenerArns: listenerArns });
  return { managedLoadBalancerArn: loadBalancerArn, loadBalancerDnsName: dnsName,
    managedTargetGroupArn: targetGroupArn, targetGroupArn, managedListenerArns: listenerArns,
    endpointUrl: `${cfg.certificateArn ? 'https' : 'http'}://${dnsName}` };
}
