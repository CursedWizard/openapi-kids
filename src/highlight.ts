import type {
  ChangeStatus,
  ComponentChange,
  EndpointChange,
  FieldNode,
  HistoryCommit,
  ParamView,
  PartChange,
  ResponseView,
} from './types'

export type HighlightIndex = {
  endpoints: Map<string, EndpointChange>
  schemas: Map<string, ComponentChange>
  parameters: Map<string, ComponentChange>
  responses: Map<string, ComponentChange>
}

const empty: HighlightIndex = {
  endpoints: new Map(),
  schemas: new Map(),
  parameters: new Map(),
  responses: new Map(),
}

export function indexCommit(commit: HistoryCommit | null): HighlightIndex {
  if (!commit) return empty
  return {
    endpoints: new Map(commit.changes.endpoints.map((item) => [`${item.method} ${item.path}`, item])),
    schemas: new Map(commit.changes.schemas.map((item) => [item.name, item])),
    parameters: new Map(commit.changes.parameters.map((item) => [item.name, item])),
    responses: new Map(commit.changes.responses.map((item) => [item.name, item])),
  }
}

export function partStatus(parts: PartChange[] | undefined, kind: PartChange['kind'], name?: string): ChangeStatus | null {
  const part = parts?.find((item) => item.kind === kind && (name == null || item.name === name || item.ref === name || item.statusCode === name))
  return part?.status ?? null
}

export function findPart(parts: PartChange[] | undefined, kind: PartChange['kind'], name?: string): PartChange | undefined {
  return parts?.find((item) => item.kind === kind && (name == null || item.name === name || item.ref === name || item.statusCode === name))
}

function blanket(change: { status: ChangeStatus } | undefined): ChangeStatus | null {
  if (!change) return null
  if (change.status === 'added' || change.status === 'removed') return change.status
  return null
}

export function operationMark(change: EndpointChange | undefined): ChangeStatus | null {
  return change?.status ?? null
}

export function summaryMark(change: EndpointChange | undefined): ChangeStatus | null {
  return blanket(change) ?? partStatus(change?.parts, 'summary')
}

export function descriptionMark(change: EndpointChange | undefined): ChangeStatus | null {
  return blanket(change) ?? partStatus(change?.parts, 'description')
}

export function parameterMark(change: EndpointChange | undefined, param: ParamView, index: HighlightIndex): ChangeStatus | null {
  const direct = blanket(change) ?? partStatus(change?.parts, 'parameter', param.refName || param.name)
  if (direct) return direct
  if (!param.refName) return null
  const component = index.parameters.get(param.refName)
  if (!component) return null
  return component.status === 'added' ? 'added' : 'modified'
}

export function responseMark(change: EndpointChange | undefined, response: ResponseView, index: HighlightIndex): ChangeStatus | null {
  const direct = blanket(change) ?? partStatus(change?.parts, 'response', response.status)
  if (direct) return direct
  if (response.refName && index.responses.has(response.refName)) {
    const component = index.responses.get(response.refName)!
    return component.status === 'added' ? 'added' : 'modified'
  }
  if (response.schemaName && index.schemas.has(response.schemaName)) {
    const schema = index.schemas.get(response.schemaName)!
    return schema.status === 'added' ? 'added' : 'modified'
  }
  return null
}

export function schemaDescriptionMark(change: ComponentChange | undefined): ChangeStatus | null {
  return blanket(change) ?? partStatus(change?.parts, 'description')
}

export function schemaTypeMark(change: ComponentChange | undefined): ChangeStatus | null {
  return blanket(change) ?? partStatus(change?.parts, 'type') ?? partStatus(change?.parts, 'schema')
}

export function fieldMark(parentSchema: string | undefined, field: FieldNode, index: HighlightIndex): ChangeStatus | null {
  if (parentSchema) {
    const change = index.schemas.get(parentSchema)
    const own = blanket(change) ?? partStatus(change?.parts, 'field', field.name)
    if (own) return own
  }
  const referenced = field.refName || field.itemRefName
  if (!referenced) return null
  const target = index.schemas.get(referenced)
  if (!target) return null
  return target.status === 'added' ? 'added' : 'modified'
}

export function formatWhen(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function changePhrase(commit: HistoryCommit): string {
  const endpoints = commit.changes.endpoints
  const schemas = commit.changes.schemas
  const bits: string[] = []
  const added = endpoints.filter((item) => item.status === 'added').length
  const modified = endpoints.filter((item) => item.status === 'modified').length
  const removed = endpoints.filter((item) => item.status === 'removed').length
  if (added) bits.push(`${added} endpoint${added === 1 ? '' : 's'} added`)
  if (modified) bits.push(`${modified} endpoint${modified === 1 ? '' : 's'} updated`)
  if (removed) bits.push(`${removed} endpoint${removed === 1 ? '' : 's'} removed`)
  const schemaBits = countComponents(schemas)
  if (schemaBits) bits.push(schemaBits)
  const parameterBits = countComponents(commit.changes.parameters, 'parameter')
  if (parameterBits) bits.push(parameterBits)
  const responseBits = countComponents(commit.changes.responses, 'response')
  if (responseBits) bits.push(responseBits)
  return bits.join(' · ') || 'No structural changes'
}

function countComponents(items: ComponentChange[], noun = 'schema'): string {
  if (!items.length) return ''
  const added = items.filter((item) => item.status === 'added').length
  const modified = items.filter((item) => item.status === 'modified').length
  const removed = items.filter((item) => item.status === 'removed').length
  const bits = [
    added ? `${added} added` : '',
    modified ? `${modified} updated` : '',
    removed ? `${removed} removed` : '',
  ].filter(Boolean)
  const label = items.length === 1 ? noun : `${noun}s`
  return `${bits.join(', ')} ${label}`
}

export function endpointPartLabel(change: EndpointChange): string {
  if (change.status === 'added') return 'Added'
  if (change.status === 'removed') return 'Removed'
  const labels = change.parts.map((part) => {
    if (part.kind === 'parameter') return part.name || 'parameter'
    if (part.kind === 'response') return `${part.statusCode} response`
    if (part.kind === 'requestBody') return 'request body'
    return part.kind
  })
  return labels.join(', ')
}
