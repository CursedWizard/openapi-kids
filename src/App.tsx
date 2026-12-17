import { useEffect, useMemo, useRef, useState } from 'react'
import specSource from '../openapi.yaml?raw'
import historyFile from '../openapi-history.json'
import { indexCommit } from './highlight'
import { parseSpec } from './parseSpec'
import type { HistoryFile } from './types'
import {
  OperationDetail,
  Overview,
  RemovedOperation,
  RemovedSchema,
  RevisionList,
  SchemaBody,
  cx,
} from './views'

const history = historyFile as HistoryFile

type View =
  | { kind: 'overview' }
  | { kind: 'operation'; id: string }
  | { kind: 'schema'; name: string }

function readLocation(): { view: View; rev: string | null } {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const rev = params.get('rev')
  const schema = params.get('schema')
  const operation = params.get('op')
  if (schema) return { view: { kind: 'schema', name: schema }, rev }
  if (operation) return { view: { kind: 'operation', id: operation }, rev }
  return { view: { kind: 'overview' }, rev }
}

function commitByRev(rev: string | null) {
  if (!rev) return null
  return history.commits.find((commit) => commit.hash === rev || commit.shortHash === rev || commit.hash.startsWith(rev)) ?? null
}

export function App() {
  const spec = useMemo(() => parseSpec(specSource), [])
  const commits = useMemo(() => [...history.commits].reverse(), [])
  const initial = useMemo(() => readLocation(), [])
  const [view, setView] = useState<View>(initial.view)
  const [commitHash, setCommitHash] = useState<string | null>(commitByRev(initial.rev)?.hash ?? null)
  const [query, setQuery] = useState('')
  const [changedOnly, setChangedOnly] = useState(false)
  const [library, setLibrary] = useState<'endpoints' | 'schemas'>(initial.view.kind === 'schema' ? 'schemas' : 'endpoints')
  const stageRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const commit = commits.find((item) => item.hash === commitHash) ?? null
  const highlight = useMemo(() => indexCommit(commit), [commit])
  const schemaByName = useMemo(() => new Map(spec.schemas.map((schema) => [schema.name, schema.node])), [spec])
  const needle = query.trim().toLowerCase()
  const viewKey = view.kind === 'operation' ? `op:${view.id}` : view.kind === 'schema' ? `schema:${view.name}` : 'overview'
  const revKey = commit?.hash ?? ''
  const ignoreHistory = useRef(false)
  const historyDepth = useRef(0)
  const seenLocation = useRef<string | null>(null)
  const [canGoBack, setCanGoBack] = useState(false)

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const state = event.state as { view?: View; rev?: string | null; depth?: number } | null
      ignoreHistory.current = true
      const depth = state?.depth ?? 0
      historyDepth.current = depth
      setCanGoBack(depth > 0)
      if (state?.view) {
        setView(state.view)
        setLibrary(state.view.kind === 'schema' ? 'schemas' : 'endpoints')
        setCommitHash(state.rev ?? null)
        return
      }
      const loc = readLocation()
      setView(loc.view)
      setLibrary(loc.view.kind === 'schema' ? 'schemas' : 'endpoints')
      setCommitHash(commitByRev(loc.rev)?.hash ?? null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams()
    if (view.kind === 'operation') params.set('op', view.id)
    if (view.kind === 'schema') params.set('schema', view.name)
    if (commit) params.set('rev', commit.shortHash)
    const next = params.toString()
    const url = `${window.location.pathname}${window.location.search}${next ? `#${next}` : ''}`
    const key = `${viewKey}|${revKey}`
    if (ignoreHistory.current) {
      ignoreHistory.current = false
      seenLocation.current = key
      return
    }
    const state = { view, rev: commit?.hash ?? null, depth: historyDepth.current }
    if (seenLocation.current === null) {
      seenLocation.current = key
      window.history.replaceState(state, '', url)
      return
    }
    const previousView = seenLocation.current.split('|')[0]
    seenLocation.current = key
    if (previousView !== viewKey) {
      historyDepth.current += 1
      window.history.pushState({ ...state, depth: historyDepth.current }, '', url)
      setCanGoBack(true)
      return
    }
    window.history.replaceState(state, '', url)
  }, [view, viewKey, commit, revKey])

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const mark = stageRef.current?.querySelector('.mark')
      if (commit && mark) mark.scrollIntoView({ block: 'nearest' })
      else stageRef.current?.scrollTo({ top: 0 })
    })
    return () => cancelAnimationFrame(frame)
  }, [view, commitHash, commit])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      const typing = target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      if (event.key === '/' && !typing) {
        event.preventDefault()
        searchRef.current?.focus()
      }
      if (event.key === 'Escape' && commitHash && !typing) setCommitHash(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [commitHash])

  function openOperation(id: string, libraryToo = true) {
    if (libraryToo) setLibrary('endpoints')
    setView((current) => (current.kind === 'operation' && current.id === id ? current : { kind: 'operation', id }))
  }

  function openSchema(name: string) {
    setLibrary('schemas')
    setView((current) => (current.kind === 'schema' && current.name === name ? current : { kind: 'schema', name }))
  }

  function selectCommit(hash: string) {
    if (commitHash === hash) {
      setCommitHash(null)
      setChangedOnly(false)
      return
    }
    const next = history.commits.find((item) => item.hash === hash)
    setCommitHash(hash)
    if (!next) return
    const endpointIds = new Set(next.changes.endpoints.map((item) => `${item.method} ${item.path}`))
    const schemaNames = new Set(next.changes.schemas.map((item) => item.name))
    const viewingOperation = view.kind === 'operation' && endpointIds.has(view.id)
    const viewingSchema = view.kind === 'schema' && schemaNames.has(view.name)
    if (viewingOperation || viewingSchema) return
    const endpoint = next.changes.endpoints.find((item) => item.status !== 'removed') || next.changes.endpoints[0]
    if (endpoint) {
      openOperation(`${endpoint.method} ${endpoint.path}`)
      return
    }
    const schema = next.changes.schemas.find((item) => item.status !== 'removed') || next.changes.schemas[0]
    if (schema) openSchema(schema.name)
  }

  const operations = spec.operations.filter((operation) => {
    if (changedOnly && commit && !highlight.endpoints.has(operation.id)) return false
    if (!needle) return true
    return [operation.path, operation.summary, operation.operationId, operation.tag, operation.description]
      .join('\n')
      .toLowerCase()
      .includes(needle)
  })
  const removedOperations =
    commit?.changes.endpoints.filter((endpoint) => {
      const id = `${endpoint.method} ${endpoint.path}`
      if (spec.operations.some((operation) => operation.id === id)) return false
      if (changedOnly && endpoint.status !== 'removed' && !highlight.endpoints.has(id)) return false
      if (!needle) return true
      return [endpoint.path, endpoint.summary, endpoint.operationId, endpoint.tag].join('\n').toLowerCase().includes(needle)
    }) ?? []

  const schemas = spec.schemas.filter((schema) => {
    if (changedOnly && commit && !highlight.schemas.has(schema.name)) return false
    if (!needle) return true
    return [schema.name, schema.node.description, ...schema.node.fields.map((field) => field.name)]
      .join('\n')
      .toLowerCase()
      .includes(needle)
  })
  const removedSchemas =
    commit?.changes.schemas.filter((schema) => {
      if (spec.schemas.some((item) => item.name === schema.name)) return false
      if (!needle) return true
      return schema.name.toLowerCase().includes(needle)
    }) ?? []

  const selectedOperation = view.kind === 'operation' ? spec.operations.find((operation) => operation.id === view.id) : undefined
  const removedOperation =
    view.kind === 'operation' && !selectedOperation
      ? commit?.changes.endpoints.find((endpoint) => `${endpoint.method} ${endpoint.path}` === view.id)
      : undefined
  const selectedSchema = view.kind === 'schema' ? spec.schemas.find((schema) => schema.name === view.name) : undefined

  return (
    <div className="app">
      <aside className="nav">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            K
          </span>
          <span className="brand-copy">
            <span className="brand-kicker">Flario</span>
            <strong>{spec.title} API</strong>
          </span>
        </div>
        <label className="search">
          <span className="sr">Search the spec</span>
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search paths, fields, schemas"
            spellCheck={false}
          />
        </label>
        <div className="tabs" role="tablist">
          <button
            type="button"
            className={cx('tab', library === 'endpoints' && 'is-on')}
            onClick={() => setLibrary('endpoints')}
          >
            Endpoints
            <span>{spec.operations.length}</span>
          </button>
          <button type="button" className={cx('tab', library === 'schemas' && 'is-on')} onClick={() => setLibrary('schemas')}>
            Schemas
            <span>{spec.schemas.length}</span>
          </button>
        </div>
        <div className="nav-scroll">
          {library === 'endpoints' ? (
            <>
              <button
                type="button"
                className={cx('nav-item overview-item', view.kind === 'overview' && 'is-selected')}
                onClick={() => setView({ kind: 'overview' })}
              >
                <span className="nav-path">Overview</span>
                <span className="nav-summary">
                  {spec.version} · {spec.operations.length} operations
                </span>
              </button>
              {spec.tags.map((tag) => {
                const items = operations.filter((operation) => operation.tag === tag.name)
                if (!items.length) return null
                return (
                  <div key={tag.name} className="nav-group">
                    <p className="group-label">{tag.name}</p>
                    {items.map((operation) => {
                      const status = highlight.endpoints.get(operation.id)?.status
                      return (
                        <button
                          key={operation.id}
                          type="button"
                          className={cx(
                            'nav-item',
                            view.kind === 'operation' && view.id === operation.id && 'is-selected',
                            status && `is-${status}`,
                            commit && !status && 'is-quiet',
                          )}
                          onClick={() => openOperation(operation.id, false)}
                        >
                          <span className={cx('nav-method', `method-${operation.method}`)}>{operation.method}</span>
                          <span className="nav-copy">
                            <span className="nav-path">{operation.path}</span>
                            <span className="nav-summary">{operation.summary || operation.operationId}</span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )
              })}
              {removedOperations.length > 0 && (
                <div className="nav-group">
                  <p className="group-label">Removed</p>
                  {removedOperations.map((endpoint) => {
                    const id = `${endpoint.method} ${endpoint.path}`
                    return (
                      <button
                        key={id}
                        type="button"
                        className={cx('nav-item', 'is-removed', view.kind === 'operation' && view.id === id && 'is-selected')}
                        onClick={() => openOperation(id, false)}
                      >
                        <span className={cx('nav-method', `method-${endpoint.method}`)}>{endpoint.method}</span>
                        <span className="nav-copy">
                          <span className="nav-path">{endpoint.path}</span>
                          <span className="nav-summary">{endpoint.summary || 'Removed'}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
              {operations.length === 0 && removedOperations.length === 0 && <p className="nav-empty">Nothing matches.</p>}
            </>
          ) : (
            <>
              {schemas.map((schema) => {
                const status = highlight.schemas.get(schema.name)?.status
                return (
                  <button
                    key={schema.name}
                    type="button"
                    className={cx(
                      'nav-item',
                      view.kind === 'schema' && view.name === schema.name && 'is-selected',
                      status && `is-${status}`,
                      commit && !status && 'is-quiet',
                    )}
                    onClick={() => openSchema(schema.name)}
                  >
                    <span className="nav-copy">
                      <span className="nav-path">{schema.name}</span>
                      <span className="nav-summary">{schema.node.typeLabel}</span>
                    </span>
                  </button>
                )
              })}
              {removedSchemas.length > 0 && (
                <div className="nav-group">
                  <p className="group-label">Removed</p>
                  {removedSchemas.map((schema) => (
                    <button
                      key={schema.name}
                      type="button"
                      className={cx('nav-item', 'is-removed', view.kind === 'schema' && view.name === schema.name && 'is-selected')}
                      onClick={() => openSchema(schema.name)}
                    >
                      <span className="nav-path">{schema.name}</span>
                    </button>
                  ))}
                </div>
              )}
              {schemas.length === 0 && removedSchemas.length === 0 && <p className="nav-empty">Nothing matches.</p>}
            </>
          )}
        </div>
      </aside>
      <main className="stage" ref={stageRef}>
        {(commit || canGoBack) && (
          <div className="banner">
            <div>
              {canGoBack && (
                <button type="button" className="ghost-button back-button" onClick={() => window.history.back()}>
                  Back
                </button>
              )}
              {commit && (
                <>
                  <p className="banner-kicker">{commit.shortHash}</p>
                  <p className="banner-title">{commit.subject}</p>
                  <p className="banner-legend">
                    <span><i className="dot dot-added" />Added</span>
                    <span><i className="dot dot-modified" />Updated</span>
                    <span><i className="dot dot-removed" />Removed</span>
                  </p>
                </>
              )}
            </div>
            {commit && (
              <div className="banner-actions">
                <button type="button" className={cx('ghost-button', changedOnly && 'is-on')} onClick={() => setChangedOnly((value) => !value)}>
                  {changedOnly ? 'Showing changes' : 'Changes only'}
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => {
                    setCommitHash(null)
                    setChangedOnly(false)
                  }}
                >
                  Clear
                </button>
              </div>
            )}
          </div>
        )}
        <div className="stage-inner">
          {view.kind === 'overview' && (
            <Overview
              spec={spec}
              onOpenTag={(tag) => {
                const first = spec.operations.find((operation) => operation.tag === tag)
                if (first) openOperation(first.id)
              }}
            />
          )}
          {selectedOperation && (
            <OperationDetail operation={selectedOperation} spec={spec} schemas={schemaByName} index={highlight} onOpenSchema={openSchema} />
          )}
          {removedOperation && <RemovedOperation change={removedOperation} />}
          {view.kind === 'operation' && !selectedOperation && !removedOperation && (
            <article className="doc">
              <h1>Endpoint not in this spec</h1>
              <p className="muted">That operation is not part of the current OpenAPI file.</p>
            </article>
          )}
          {selectedSchema && (
            <SchemaBody name={selectedSchema.name} node={selectedSchema.node} schemas={schemaByName} index={highlight} onOpenSchema={openSchema} />
          )}
          {view.kind === 'schema' && !selectedSchema && commit && <RemovedSchema name={view.name} commit={commit} />}
          {view.kind === 'schema' && !selectedSchema && !commit && (
            <article className="doc">
              <h1>Schema not in this spec</h1>
            </article>
          )}
        </div>
      </main>
      <RevisionList
        commits={commits}
        selectedHash={commitHash}
        onSelect={selectCommit}
        onOpenOperation={(id) => openOperation(id)}
        onOpenSchema={openSchema}
      />
    </div>
  )
}
