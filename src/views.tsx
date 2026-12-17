import { useState, type ReactNode } from 'react'
import type { HighlightIndex } from './highlight'
import {
  changePhrase,
  descriptionMark,
  endpointPartLabel,
  fieldMark,
  findPart,
  formatWhen,
  parameterMark,
  responseMark,
  schemaDescriptionMark,
  schemaTypeMark,
  summaryMark,
} from './highlight'
import type {
  ChangeStatus,
  EndpointChange,
  FieldNode,
  HistoryCommit,
  OperationView,
  PartChange,
  ResponseView,
  SchemaNode,
  SpecModel,
  VariantNode,
} from './types'

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

function formatExample(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? ''
  } catch {
    return String(value)
  }
}

function statusWord(status: ChangeStatus): string {
  if (status === 'added') return 'Added'
  if (status === 'modified') return 'Updated'
  return 'Removed'
}

export function Mark({
  status,
  labeled = true,
  children,
}: {
  status: ChangeStatus | null
  labeled?: boolean
  children: ReactNode
}) {
  if (!status) return <div className="block">{children}</div>
  return (
    <div className={cx('mark', `mark-${status}`, !labeled && 'is-unlabeled')}>
      {labeled && <span className={cx('pill', `pill-${status}`)}>{statusWord(status)}</span>}
      {children}
    </div>
  )
}

export function Prose({ text }: { text: string }) {
  if (!text.trim()) return null
  const blocks = text.trim().split(/\n{2,}/)
  return (
    <div className="prose">
      {blocks.map((block, index) => (
        <p key={index}>{inlineCode(block.replace(/\n/g, ' '))}</p>
      ))}
    </div>
  )
}

function inlineCode(text: string): ReactNode {
  const parts = text.split(/(`[^`]+`)/g)
  return parts.map((part, index) =>
    part.startsWith('`') && part.endsWith('`') ? <code key={index}>{part.slice(1, -1)}</code> : <span key={index}>{part}</span>,
  )
}

function ChangeNote({ part }: { part?: PartChange }) {
  if (!part || (part.before == null && part.after == null)) return null
  return (
    <div className="change-note">
      {part.before != null && (
        <p>
          <span>Was</span>
          {part.before}
        </p>
      )}
      {part.after != null && (
        <p>
          <span>Now</span>
          {part.after}
        </p>
      )}
    </div>
  )
}

function TypeLink({
  name,
  suffix = '',
  onOpen,
}: {
  name?: string
  suffix?: string
  onOpen: (name: string) => void
}) {
  if (!name) return null
  return (
    <button type="button" className="ref" onClick={() => onOpen(name)}>
      {name}
      {suffix}
    </button>
  )
}

function Constraints({ items }: { items: string[] }) {
  const unique = [...new Set(items)]
  if (!unique.length) return null
  return <p className="constraints">{unique.join(' · ')}</p>
}

function EnumList({ values }: { values: string[] }) {
  if (!values.length) return null
  return (
    <ul className="enum-list">
      {values.map((value) => (
        <li key={value}>{value}</li>
      ))}
    </ul>
  )
}

type SchemaCatalog = ReadonlyMap<string, SchemaNode>

function itemContent(field: FieldNode, schemas: SchemaCatalog): { fields: FieldNode[]; variants: VariantNode[]; parent?: string } {
  const item = field.itemRefName ? schemas.get(field.itemRefName) : undefined
  return {
    fields: item && item.fields.length > 0 ? item.fields : field.fields,
    variants: item && item.variants.length > 0 ? item.variants : field.variants,
    parent: field.itemRefName,
  }
}

function ItemsFields({
  field,
  schemas,
  index,
  labeled,
  onOpenSchema,
}: {
  field: FieldNode
  schemas: SchemaCatalog
  index: HighlightIndex
  labeled: boolean
  onOpenSchema: (name: string) => void
}) {
  const [open, setOpen] = useState(true)
  const content = itemContent(field, schemas)
  if (content.fields.length === 0 && content.variants.length === 0) return null
  return (
    <div className="items-panel">
      <button type="button" className={cx('items-toggle', open && 'is-open')} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? 'Hide item fields' : 'Show item fields'}
      </button>
      {open && (
        <div className="items-body">
          {content.fields.length > 0 && (
            <SchemaFields
              parentSchema={content.parent}
              fields={content.fields}
              schemas={schemas}
              index={index}
              labeled={labeled}
              onOpenSchema={onOpenSchema}
            />
          )}
          {content.variants.map((variant) => {
            const node = schemas.get(variant.schemaName)
            return (
              <div key={variant.schemaName} className="item-variant">
                <div className="field-head">
                  {variant.mapping && <span className="where">{variant.mapping}</span>}
                  <TypeLink name={variant.schemaName} onOpen={onOpenSchema} />
                </div>
                {node && node.fields.length > 0 && (
                  <SchemaFields
                    parentSchema={variant.schemaName}
                    fields={node.fields}
                    schemas={schemas}
                    index={index}
                    labeled={labeled}
                    onOpenSchema={onOpenSchema}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function SchemaFields({
  parentSchema,
  fields,
  schemas,
  index,
  labeled,
  onOpenSchema,
}: {
  parentSchema?: string
  fields: FieldNode[]
  schemas: SchemaCatalog
  index: HighlightIndex
  labeled: boolean
  onOpenSchema: (name: string) => void
}) {
  if (!fields.length) return null
  return (
    <div className="fields">
      {fields.map((field) => {
        const status = fieldMark(parentSchema, field, index)
        const items = field.name === 'items' ? itemContent(field, schemas) : null
        const expandable = Boolean(items && (items.fields.length > 0 || items.variants.length > 0))
        return (
          <Mark key={field.name} status={status} labeled={labeled && Boolean(status)}>
            <div className="field">
              <div className="field-head">
                <span className="field-name">{field.name}</span>
                {field.required && <span className="required">required</span>}
                {field.nullable && <span className="required">null</span>}
                <TypeLink name={field.refName} onOpen={onOpenSchema} />
                <TypeLink name={field.itemRefName} suffix="[]" onOpen={onOpenSchema} />
                {!field.refName && !field.itemRefName && <span className="type">{field.typeLabel}</span>}
              </div>
              <Prose text={field.description} />
              <Constraints items={field.constraints} />
              <EnumList values={field.enumValues} />
              {field.variants.length > 0 && (
                <VariantList variants={field.variants} discriminator={field.discriminator} index={index} onOpenSchema={onOpenSchema} />
              )}
              {expandable && (
                <ItemsFields field={field} schemas={schemas} index={index} labeled={labeled} onOpenSchema={onOpenSchema} />
              )}
              {!expandable && field.fields.length > 0 && (
                <SchemaFields
                  parentSchema={field.refName || field.itemRefName}
                  fields={field.fields}
                  schemas={schemas}
                  index={index}
                  labeled={labeled}
                  onOpenSchema={onOpenSchema}
                />
              )}
            </div>
          </Mark>
        )
      })}
    </div>
  )
}

function VariantList({
  variants,
  discriminator,
  index,
  onOpenSchema,
}: {
  variants: VariantNode[]
  discriminator?: string
  index: HighlightIndex
  onOpenSchema: (name: string) => void
}) {
  return (
    <div className="variants">
      {discriminator && <p className="constraints">Discriminator `{discriminator}`</p>}
      <div className="variant-row">
        {variants.map((variant) => {
          const status = index.schemas.get(variant.schemaName)?.status ?? null
          return (
            <button
              key={variant.schemaName}
              type="button"
              className={cx('variant', status && `is-${status}`)}
              onClick={() => onOpenSchema(variant.schemaName)}
            >
              {variant.mapping && <span>{variant.mapping}</span>}
              {variant.schemaName}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function SchemaBody({
  name,
  node,
  schemas,
  index,
  onOpenSchema,
}: {
  name: string
  node: SchemaNode
  schemas: SchemaCatalog
  index: HighlightIndex
  onOpenSchema: (name: string) => void
}) {
  const change = index.schemas.get(name)
  const whole = change?.status === 'added' || change?.status === 'removed'
  return (
    <article className="doc">
      <p className="kicker">Schema</p>
      <Mark status={schemaTypeMark(change)} labeled={!whole}>
        <h1>{name}</h1>
        <p className="type-line">{node.typeLabel}</p>
        <Constraints items={node.constraints} />
      </Mark>
      <Mark status={schemaDescriptionMark(change)} labeled={!whole}>
        <Prose text={node.description} />
        <ChangeNote part={findPart(change?.parts, 'description')} />
      </Mark>
      {node.enumValues.length > 0 && <EnumList values={node.enumValues} />}
      {node.variants.length > 0 && (
        <>
          <h2>Variants</h2>
          <VariantList variants={node.variants} discriminator={node.discriminator} index={index} onOpenSchema={onOpenSchema} />
        </>
      )}
      {node.fields.length > 0 && (
        <>
          <h2>Fields</h2>
          <SchemaFields
            parentSchema={name}
            fields={node.fields}
            schemas={schemas}
            index={index}
            labeled={!whole}
            onOpenSchema={onOpenSchema}
          />
        </>
      )}
    </article>
  )
}

function ResponseBlock({
  response,
  change,
  schemas,
  index,
  labeled,
  onOpenSchema,
}: {
  response: ResponseView
  change: EndpointChange | undefined
  schemas: SchemaCatalog
  index: HighlightIndex
  labeled: boolean
  onOpenSchema: (name: string) => void
}) {
  const status = responseMark(change, response, index)
  return (
    <Mark status={status} labeled={labeled && Boolean(status)}>
      <div className="response">
        <div className="field-head">
          <span className={cx('status-code', response.status.startsWith('2') && 'is-ok')}>{response.status}</span>
          {response.refName && <TypeLink name={response.refName} onOpen={onOpenSchema} />}
          {response.schemaName && response.schemaName !== response.refName && (
            <TypeLink name={response.schemaName} onOpen={onOpenSchema} />
          )}
        </div>
        <Prose text={response.description} />
        {response.schema && response.schema.fields.length > 0 && (
          <SchemaFields
            parentSchema={response.schemaName}
            fields={response.schema.fields}
            schemas={schemas}
            index={index}
            labeled={labeled}
            onOpenSchema={onOpenSchema}
          />
        )}
        {response.schema && response.schema.variants.length > 0 && (
          <VariantList
            variants={response.schema.variants}
            discriminator={response.schema.discriminator}
            index={index}
            onOpenSchema={onOpenSchema}
          />
        )}
        {response.example != null && <pre className="example">{formatExample(response.example)}</pre>}
      </div>
    </Mark>
  )
}

export function OperationDetail({
  operation,
  spec,
  schemas,
  index,
  onOpenSchema,
}: {
  operation: OperationView
  spec: SpecModel
  schemas: SchemaCatalog
  index: HighlightIndex
  onOpenSchema: (name: string) => void
}) {
  const change = index.endpoints.get(operation.id)
  const whole = change?.status === 'added' || change?.status === 'removed'
  const summaryStatus = summaryMark(change)
  const descriptionStatus = descriptionMark(change)
  return (
    <article className="doc">
      <p className="kicker">
        {operation.tag}
        {operation.operationId && <span> · {operation.operationId}</span>}
      </p>
      <div className="op-path">
        <span className={cx('method-badge', `method-${operation.method}`)}>{operation.method}</span>
        <code>{operation.path}</code>
      </div>
      <Mark status={summaryStatus} labeled={!whole && Boolean(summaryStatus)}>
        <h1>{operation.summary || operation.operationId || operation.path}</h1>
        <ChangeNote part={findPart(change?.parts, 'summary')} />
      </Mark>
      <Mark status={descriptionStatus} labeled={!whole && Boolean(descriptionStatus)}>
        <Prose text={operation.description} />
        <ChangeNote part={findPart(change?.parts, 'description')} />
      </Mark>
      {spec.security.length > 0 && (
        <p className="auth-line">
          Auth
          {spec.security.map((name) => (
            <span key={name} className="chip">
              {name}
            </span>
          ))}
        </p>
      )}
      <h2>Parameters</h2>
      {operation.parameters.length === 0 && <p className="muted">No parameters.</p>}
      <div className="stack">
        {operation.parameters.map((param) => {
          const status = parameterMark(change, param, index)
          const component = param.refName ? index.parameters.get(param.refName) : undefined
          return (
            <Mark key={`${param.in}:${param.name}`} status={status} labeled={!whole && Boolean(status)}>
              <div className="param">
                <div className="field-head">
                  <span className="field-name">{param.name}</span>
                  <span className="where">{param.in}</span>
                  {param.required && <span className="required">required</span>}
                  {param.refName ? <TypeLink name={param.refName} onOpen={onOpenSchema} /> : <span className="type">{param.typeLabel}</span>}
                </div>
                <Prose text={param.description} />
                <ChangeNote part={findPart(component?.parts, 'description')} />
                <Constraints items={param.constraints} />
                <EnumList values={param.enumValues} />
              </div>
            </Mark>
          )
        })}
      </div>
      <h2>Responses</h2>
      <div className="stack">
        {operation.responses.map((response) => (
          <ResponseBlock
            key={response.status}
            response={response}
            change={change}
            schemas={schemas}
            index={index}
            labeled={!whole}
            onOpenSchema={onOpenSchema}
          />
        ))}
      </div>
    </article>
  )
}

export function RemovedOperation({ change }: { change: EndpointChange }) {
  return (
    <article className="doc">
      <p className="kicker">{change.tag || 'Removed'}</p>
      <div className="mark mark-removed">
        <span className="pill pill-removed">Removed</span>
        <div className="op-path">
          <span className={cx('method-badge', `method-${change.method}`)}>{change.method}</span>
          <code>{change.path}</code>
        </div>
        <h1>{change.summary || change.operationId || change.path}</h1>
        <p className="muted">This endpoint was removed in the selected revision and is not in the current spec.</p>
      </div>
    </article>
  )
}

export function RemovedSchema({ name, commit }: { name: string; commit: HistoryCommit }) {
  const change = commit.changes.schemas.find((item) => item.name === name)
  return (
    <article className="doc">
      <p className="kicker">Schema</p>
      <div className="mark mark-removed">
        <span className="pill pill-removed">Removed</span>
        <h1>{name}</h1>
        <p className="muted">This schema was removed in the selected revision and is not in the current spec.</p>
        {change && change.parts.length > 0 && (
          <ul className="enum-list">
            {change.parts
              .filter((part) => part.kind === 'field' && part.name)
              .map((part) => (
                <li key={part.name}>{part.name}</li>
              ))}
          </ul>
        )}
      </div>
    </article>
  )
}

export function Overview({ spec, onOpenTag }: { spec: SpecModel; onOpenTag: (tag: string) => void }) {
  return (
    <article className="doc overview">
      <p className="kicker">OpenAPI {spec.version}</p>
      <h1>{spec.title}</h1>
      <div className="meta-row">
        {spec.servers.map((server) => (
          <span key={server} className="chip chip-strong">
            {server}
          </span>
        ))}
        {spec.security.map((name) => (
          <span key={name} className="chip">
            {name}
          </span>
        ))}
      </div>
      <Prose text={spec.description} />
      <h2>Areas</h2>
      <div className="tag-grid">
        {spec.tags.map((tag) => {
          const count = spec.operations.filter((operation) => operation.tag === tag.name).length
          if (!count) return null
          return (
            <button key={tag.name} type="button" className="tag-card" onClick={() => onOpenTag(tag.name)}>
              <span className="tag-count">{count}</span>
              <strong>{tag.name}</strong>
              <Prose text={tag.description} />
            </button>
          )
        })}
      </div>
    </article>
  )
}

export function RevisionList({
  commits,
  selectedHash,
  onSelect,
  onOpenOperation,
  onOpenSchema,
}: {
  commits: HistoryCommit[]
  selectedHash: string | null
  onSelect: (hash: string) => void
  onOpenOperation: (id: string) => void
  onOpenSchema: (name: string) => void
}) {
  return (
    <aside className="revisions">
      <div className="revisions-head">
        <h2>Revisions</h2>
        <p>Each commit that touched the spec. Select one to mark what it added or updated.</p>
      </div>
      <ol className="rev-list">
        {commits.map((commit) => {
          const selected = commit.hash === selectedHash
          return (
            <li key={commit.hash} className={cx('rev', selected && 'is-on')}>
              <button type="button" className="rev-button" onClick={() => onSelect(commit.hash)} aria-pressed={selected}>
                <span className="rev-hash">{commit.shortHash}</span>
                <span className="rev-subject">{commit.subject}</span>
                <span className="rev-meta">
                  <time dateTime={commit.date}>{formatWhen(commit.date)}</time>
                  <span className="stat-add">+{commit.additions}</span>
                  <span className="stat-del">−{commit.deletions}</span>
                </span>
                <span className="rev-phrase">{changePhrase(commit)}</span>
              </button>
              {selected && (
                <div className="change-list">
                  {commit.changes.endpoints.length > 0 && <p className="group-label light">Endpoints</p>}
                  {commit.changes.endpoints.map((endpoint) => (
                    <button
                      key={`${endpoint.method} ${endpoint.path}`}
                      type="button"
                      className={cx('change-button', `is-${endpoint.status}`)}
                      onClick={() => onOpenOperation(`${endpoint.method} ${endpoint.path}`)}
                    >
                      <span className={cx('method-badge', `method-${endpoint.method}`)}>{endpoint.method}</span>
                      <span>
                        <strong>{endpoint.path}</strong>
                        <small>{endpointPartLabel(endpoint)}</small>
                      </span>
                    </button>
                  ))}
                  {commit.changes.schemas.length > 0 && <p className="group-label light">Schemas</p>}
                  {commit.changes.schemas.length > 0 && (
                    <div className="schema-scroll">
                      {commit.changes.schemas.map((schema) => (
                        <button
                          key={schema.name}
                          type="button"
                          className={cx('change-button', `is-${schema.status}`)}
                          onClick={() => onOpenSchema(schema.name)}
                        >
                          <span>
                            <strong>{schema.name}</strong>
                            <small>{statusWord(schema.status)}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {commit.changes.parameters.length > 0 && <p className="group-label light">Parameters</p>}
                  {commit.changes.parameters.map((parameter) => (
                    <p key={parameter.name} className={cx('change-note-row', `is-${parameter.status}`)}>
                      {parameter.name}
                      <small>{statusWord(parameter.status)}</small>
                    </p>
                  ))}
                  <details className="raw-diff">
                    <summary>Unified diff</summary>
                    <DiffView diff={commit.diff} />
                  </details>
                </div>
              )}
            </li>
          )
        })}
      </ol>
      {commits.length === 0 && <p className="muted pad">No commits have been recorded yet.</p>}
    </aside>
  )
}

function DiffView({ diff }: { diff: string }) {
  const lines = diff.split('\n')
  return (
    <pre className="diff">
      {lines.map((line, index) => {
        const kind =
          line.startsWith('+++') || line.startsWith('---')
            ? 'diff-file'
            : line.startsWith('+')
              ? 'diff-add'
              : line.startsWith('-')
                ? 'diff-del'
                : line.startsWith('@@')
                  ? 'diff-hunk'
                  : ''
        return (
          <div key={index} className={kind}>
            {line || ' '}
          </div>
        )
      })}
    </pre>
  )
}
