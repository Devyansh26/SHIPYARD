import { useEffect, useMemo, useRef, useState } from 'react'
import type { Service } from '../lib/types'
import { CloseIcon, PlusIcon, SearchIcon, TYPE_ICON } from '../components/icons'
import { PresetGlyph, type DragNodePayload } from './ServiceToolPanel'
import { searchCatalog, type SearchCatalogItem } from './presets'

type ResultEntry =
  | { kind: 'existing'; service: Service }
  | { kind: 'catalog'; item: SearchCatalogItem }

type Props = {
  services: Service[]
  busy: boolean
  onSpawn: (payload: DragNodePayload) => void
  onSelectExisting: (serviceId: string) => void
}

export default function CanvasCommandSearch({
  services,
  busy,
  onSpawn,
  onSelectExisting,
}: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const existingMatches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return services
      .filter((s) => s.name.toLowerCase().includes(q) || s.serviceType.toLowerCase().includes(q))
      .slice(0, 4)
  }, [services, query])

  const catalogMatches = useMemo(() => searchCatalog(query), [query])

  const flatResults = useMemo<ResultEntry[]>(() => [
    ...existingMatches.map((service) => ({ kind: 'existing' as const, service })),
    ...catalogMatches.map((item) => ({ kind: 'catalog' as const, item })),
  ], [existingMatches, catalogMatches])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  // Global `/` and `Cmd/Ctrl + K` shortcut to focus top-middle search
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false
      const tag = target.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(true)
        inputRef.current?.focus()
        return
      }
      if (!isTyping(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/') {
        e.preventDefault()
        setOpen(true)
        inputRef.current?.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  function runEntry(entry: ResultEntry | undefined) {
    if (!entry) return
    if (entry.kind === 'existing') {
      onSelectExisting(entry.service.id)
      setOpen(false)
      setQuery('')
      inputRef.current?.blur()
      return
    }
    if (busy) return
    onSpawn({
      serviceType: entry.item.serviceType,
      deployTarget: entry.item.searchTarget ?? entry.item.preferredTarget ?? null,
      presetId: entry.item.id,
      customName: '',
    })
    setOpen(false)
    setQuery('')
    inputRef.current?.blur()
  }

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      inputRef.current?.blur()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActiveIndex((i) => (flatResults.length === 0 ? 0 : (i + 1) % flatResults.length))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      setActiveIndex((i) => (flatResults.length === 0 ? 0 : (i - 1 + flatResults.length) % flatResults.length))
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      runEntry(flatResults[activeIndex] ?? flatResults[0])
    }
  }

  return (
    <div
      ref={boxRef}
      className="absolute left-1/2 top-4 z-20 w-[min(380px,calc(100vw-2rem))] -translate-x-1/2"
    >
      {/* Solid surface search input — zero backdrop-filter so WebGL stays clean */}
      <div
        className={`flex h-10 items-center gap-2 rounded-xl border bg-surface px-3 shadow-[0_14px_36px_-20px_rgba(28,25,23,0.45)] transition ${
          open ? 'border-accent' : 'border-line hover:border-line-strong'
        }`}
      >
        <SearchIcon size={14} className="shrink-0 text-faint" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onKeyDown={handleInputKeyDown}
          placeholder="Search R2, object storage, Next.js, Postgres…"
          aria-label="Search services to add or focus"
          className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-faint"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('')
              inputRef.current?.focus()
            }}
            aria-label="Clear search"
            className="grid size-5 shrink-0 place-items-center rounded text-faint transition hover:bg-raised hover:text-ink"
          >
            <CloseIcon size={12} />
          </button>
        ) : (
          <kbd
            aria-hidden="true"
            className="hidden shrink-0 rounded border border-line bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-faint sm:inline-block"
          >
            /
          </kbd>
        )}
      </div>

      {/* Results Popover */}
      {open && (
        <div
          role="listbox"
          className="animate-pop mt-1.5 max-h-[340px] overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-[0_24px_56px_-24px_rgba(28,25,23,0.55)]"
        >
          {flatResults.length === 0 ? (
            <p className="px-3 py-5 text-center text-[12px] text-faint">
              No matching service or capability found.
            </p>
          ) : (
            <>
              {existingMatches.length > 0 && (
                <div className="mb-1">
                  <p className="px-2.5 py-1 text-[10.5px] font-medium text-faint">On canvas</p>
                  {existingMatches.map((svc, idx) => {
                    const Icon = TYPE_ICON[svc.serviceType]
                    const active = activeIndex === idx
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => runEntry({ kind: 'existing', service: svc })}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                          active ? 'bg-raised text-ink' : 'text-ink hover:bg-sunken'
                        }`}
                      >
                        <span className="grid size-6 shrink-0 place-items-center rounded-md border border-line bg-sunken text-accent">
                          <Icon size={13} />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
                          {svc.name}
                        </span>
                        <span className="shrink-0 font-mono text-[10.5px] text-faint">
                          Jump
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              <div>
                <p className="px-2.5 py-1 text-[10.5px] font-medium text-faint">
                  {query.trim() ? 'Matching services' : 'Quick add'}
                </p>
                {catalogMatches.map((item, idx) => {
                  const flatIdx = existingMatches.length + idx
                  const active = activeIndex === flatIdx
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(flatIdx)}
                      onClick={() => runEntry({ kind: 'catalog', item })}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                        active ? 'bg-raised text-ink' : 'text-ink hover:bg-sunken'
                      }`}
                    >
                      <span className="grid size-6 shrink-0 place-items-center rounded-md border border-line bg-sunken text-muted">
                        <PresetGlyph iconKey={item.iconKey} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
                        {item.label}
                        <span className="ml-1.5 font-normal text-faint">
                          · {item.providerLabel}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] text-faint">
                        {item.category}
                      </span>
                      <PlusIcon size={12} className={`shrink-0 ${active ? 'text-accent' : 'text-faint'}`} />
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
