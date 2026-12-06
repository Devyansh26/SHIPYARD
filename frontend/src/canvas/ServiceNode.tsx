import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { providerOf, type Deployment, type Service } from '../lib/types'
import { StatusDot } from '../components/ui'
import { BucketIcon, CacheIcon, EmailIcon, ExternalIcon, TYPE_ICON } from '../components/icons'
import { TYPE_META } from '../lib/meta'

export type ServiceNodeData = {
  service: Service
  latest: Deployment | null
  isWireSource?: boolean
}

export type ServiceFlowNode = Node<ServiceNodeData, 'service'>

export default function ServiceNode({ data, selected }: NodeProps<ServiceFlowNode>) {
  const { service, latest, isWireSource } = data
  const meta = TYPE_META[service.serviceType]
  const resourceKind = typeof service.serviceConfig?.resourceKind === 'string'
    ? service.serviceConfig.resourceKind
    : null
  const resourceCategory = typeof service.serviceConfig?.resourceCategory === 'string'
    ? service.serviceConfig.resourceCategory
    : null

  const Icon = resourceKind === 'r2' || resourceKind === 's3'
    ? BucketIcon
    : resourceKind === 'redis'
      ? CacheIcon
      : resourceKind === 'resend'
        ? EmailIcon
        : TYPE_ICON[service.serviceType]

  const live = latest?.status === 'healthy' && latest.url ? latest.url : null
  const idleSubLabel = resourceCategory ?? providerOf(service) ?? meta.label.toLowerCase()

  return (
    <div className="group relative">
      <Handle type="target" position={Position.Left} title="Incoming dependency" />
      <Handle type="source" position={Position.Right} title="Drag to connect" />

      <div
        title={`${service.name} · ${idleSubLabel}`}
        className={[
          'relative grid size-16 place-items-center rounded-2xl border bg-surface transition duration-150',
          selected || isWireSource
            ? 'border-accent text-ink shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-accent)_18%,transparent),0_14px_30px_-16px_rgba(194,89,10,0.42)]'
            : 'border-line text-muted shadow-[0_6px_18px_-12px_rgba(28,25,23,0.4)] group-hover:-translate-y-0.5 group-hover:border-line-strong group-hover:text-ink group-hover:shadow-[0_14px_28px_-16px_rgba(28,25,23,0.45)]',
        ].join(' ')}
      >
        <Icon size={25} />

        {/* state marker */}
        <span className="absolute -right-1 -top-1 rounded-md bg-page p-0.5">
          <StatusDot status={latest?.status ?? null} />
        </span>

        {live && (
          <a
            href={live}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            title={live}
            className="absolute -bottom-1.5 -right-1.5 grid size-5 place-items-center rounded-md border border-line bg-surface text-muted opacity-0 transition hover:border-accent hover:text-accent group-hover:opacity-100"
          >
            <ExternalIcon size={11} />
          </a>
        )}
      </div>

      <div className="pointer-events-none absolute left-1/2 top-full w-[156px] -translate-x-1/2 pt-2 text-center">
        <p className="font-display truncate text-[13px] font-semibold leading-tight text-ink">
          {service.name}
        </p>
        <p className="mt-0.5 truncate font-mono text-[10.5px] leading-tight text-faint">
          {latest
            ? (latest.status === 'healthy' ? idleSubLabel : latest.status)
            : idleSubLabel}
        </p>
      </div>
    </div>
  )
}
