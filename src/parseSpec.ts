import { parse } from 'yaml'
import type { FieldNode, OperationView, ParamView, ResponseView, SchemaNode, SpecModel, VariantNode } from './types'

type Json = Record<string, unknown>

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']

function isObject(value: unknown): value is Json {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asObject(value: unknown): Json | undefined {
  return isObject(value) ? value : undefined
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function refTail(ref: unknown): string | undefined {
  if (typeof ref !== 'string') return undefined
  const name = ref.split('/').pop()
  return name || undefined
}

function constraintsOf(raw: Json | undefined): string[] {
  if (!raw) return []
  const items: string[] = []
  if (raw.minimum != null) items.push(`min ${String(raw.minimum)}`)
  if (raw.maximum != null) items.push(`max ${String(raw.maximum)}`)
  if (raw.minLength != null) items.push(`min length ${String(raw.minLength)}`)
  if (raw.maxLength != null) items.push(`max length ${String(raw.maxLength)}`)
  if (raw.minItems != null) items.push(`min items ${String(raw.minItems)}`)
  if (raw.maxItems != null) items.push(`max items ${String(raw.maxItems)}`)
  if (raw.default !== undefined) items.push(`default ${JSON.stringify(raw.default)}`)
  if (typeof raw.pattern === 'string') items.push('pattern')
  if (raw.deprecated === true) items.push('deprecated')
  return items
}

function mergedConstraints(raw: Json | undefined, schemas: Record<string, Json>): string[] {
  if (!raw) return []
  const own = constraintsOf(raw)
  const ref = refTail(raw.$ref)
  if (ref) return [...constraintsOf(schemas[ref]), ...own]
  if (Array.isArray(raw.allOf)) {
    return [
      ...raw.allOf.flatMap((part) => mergedConstraints(asObject(part), schemas)),
      ...own,
    ]
  }
  return own
}

function enumValues(raw: Json | undefined, schemas: Record<string, Json>): string[] {
  if (!raw) return []
  if (Array.isArray(raw.enum)) return raw.enum.map((item) => String(item))
  const ref = refTail(raw.$ref)
  if (ref && Array.isArray(schemas[ref]?.enum)) return (schemas[ref].enum as unknown[]).map((item) => String(item))
  if (Array.isArray(raw.allOf)) {
    return raw.allOf.flatMap((part) => enumValues(asObject(part), schemas))
  }
  return []
}

function typeLabelOf(raw: Json | undefined, schemas: Record<string, Json>): string {
  if (!raw) return 'any'
  const ref = refTail(raw.$ref)
  if (ref) return ref
  if (Array.isArray(raw.allOf)) {
    const refPart = raw.allOf.map(asObject).find((part) => part && refTail(part.$ref))
    if (refPart) return refTail(refPart.$ref) || 'object'
    return 'object'
  }
  if (Array.isArray(raw.oneOf)) {
    const names = raw.oneOf
      .map((part) => typeLabelOf(asObject(part), schemas))
      .filter((name) => name && name !== 'any')
    return names.length ? names.join(' | ') : 'one of'
  }
  if (Array.isArray(raw.enum)) {
    const values = raw.enum.map((item) => String(item))
    if (values.join(' ').length <= 48) return values.join(' · ')
  }
  if (raw.type === 'array') {
    return `${typeLabelOf(asObject(raw.items), schemas)}[]`
  }
  const base = typeof raw.format === 'string' ? `${asString(raw.type) || 'any'} · ${raw.format}` : asString(raw.type) || 'object'
  return raw.nullable === true ? `${base} | null` : base
}

function variantsOf(raw: Json | undefined): { variants: VariantNode[]; discriminator?: string } {
  if (!raw || !Array.isArray(raw.oneOf)) return { variants: [] }
  const mapping = asObject(asObject(raw.discriminator)?.mapping) || {}
  const bySchema = new Map<string, string>()
  for (const [value, pointer] of Object.entries(mapping)) {
    const name = refTail(pointer)
    if (name) bySchema.set(name, value)
  }
  const variants = raw.oneOf.flatMap((part) => {
    const name = refTail(asObject(part)?.$ref)
    if (!name) return []
    const mappingValue = bySchema.get(name)
    return [{ schemaName: name, mapping: mappingValue }]
  })
  const property = asObject(raw.discriminator)?.propertyName
  return { variants, discriminator: typeof property === 'string' ? property : undefined }
}

function readFields(
  raw: Json | undefined,
  schemas: Record<string, Json>,
  depth: number,
  seen: Set<string>,
): FieldNode[] {
  if (!raw || depth > 1) return []
  const source = resolveObject(raw, schemas, seen)
  const properties = asObject(source.properties)
  if (!properties) return []
  const required = new Set(Array.isArray(source.required) ? source.required.map(String) : [])
  return Object.entries(properties).map(([name, value]) => {
    const property = asObject(value) || {}
    const resolved = resolveObject(property, schemas, seen)
    const item = asObject(property.items) || asObject(resolved.items)
    const childSource = property.type === 'array' || resolved.type === 'array' ? item : property
    const nested = readFields(childSource, schemas, depth + 1, seen)
    const variantSource = Array.isArray(property.oneOf) ? property : Array.isArray(resolved.oneOf) ? resolved : undefined
    const variants = variantsOf(variantSource)
    return {
      name,
      required: required.has(name),
      description: asString(property.description) || asString(resolved.description),
      typeLabel: typeLabelOf(property, schemas),
      nullable: property.nullable === true || resolved.nullable === true,
      refName: refTail(property.$ref) || refTail(rawAllOfRef(property)),
      itemRefName: refTail(item?.$ref) || refTail(rawAllOfRef(item)),
      constraints: mergedConstraints(property, schemas),
      enumValues: enumValues(property, schemas),
      fields: nested,
      variants: variants.variants,
      discriminator: variants.discriminator,
    }
  })
}

function rawAllOfRef(raw: Json | undefined): unknown {
  if (!raw || !Array.isArray(raw.allOf)) return undefined
  const part = raw.allOf.map(asObject).find((item) => item && item.$ref)
  return part?.$ref
}

function resolveObject(raw: Json, schemas: Record<string, Json>, seen: Set<string>): Json {
  const ref = refTail(raw.$ref)
  if (ref && schemas[ref] && !seen.has(ref)) {
    return schemas[ref]
  }
  if (Array.isArray(raw.allOf)) {
    const merged: Json = { properties: {}, required: [] }
    const properties: Json = {}
    const required: string[] = []
    for (const part of raw.allOf) {
      const piece = asObject(part)
      if (!piece) continue
      const resolved = piece.$ref ? resolveObject(piece, schemas, seen) : piece
      const pieceProps = asObject(resolved.properties)
      if (pieceProps) Object.assign(properties, pieceProps)
      if (Array.isArray(resolved.required)) required.push(...resolved.required.map(String))
      if (!merged.type && resolved.type) merged.type = resolved.type
      if (!merged.format && resolved.format) merged.format = resolved.format
      if (!merged.description && resolved.description) merged.description = resolved.description
      if (resolved.nullable === true) merged.nullable = true
    }
    if (raw.description) merged.description = raw.description
    if (raw.nullable === true) merged.nullable = true
    merged.properties = properties
    merged.required = required
    return merged
  }
  return raw
}

function readSchema(raw: Json | undefined, schemas: Record<string, Json>, depth: number, seen: Set<string>): SchemaNode {
  if (!raw) {
    return {
      typeLabel: 'any',
      description: '',
      nullable: false,
      constraints: [],
      enumValues: [],
      fields: [],
      variants: [],
    }
  }
  const ref = refTail(raw.$ref)
  if (ref) {
    if (seen.has(ref) || !schemas[ref] || depth > 1) {
      return {
        name: ref,
        refName: ref,
        typeLabel: ref,
        description: '',
        nullable: raw.nullable === true,
        constraints: mergedConstraints(raw, schemas),
        enumValues: enumValues(schemas[ref], schemas),
        fields: [],
        variants: [],
      }
    }
    const next = new Set(seen)
    next.add(ref)
    const node = readSchema(schemas[ref], schemas, depth + 1, next)
    node.name = ref
    node.refName = ref
    node.typeLabel = ref
    if (raw.description) node.description = asString(raw.description)
    if (raw.nullable === true) node.nullable = true
    return node
  }

  const variants = variantsOf(raw)
  const fields = variants.variants.length ? [] : readFields(raw, schemas, depth, seen)
  return {
    typeLabel: typeLabelOf(raw, schemas),
    description: asString(raw.description),
    nullable: raw.nullable === true,
    constraints: mergedConstraints(raw, schemas),
    enumValues: enumValues(raw, schemas),
    fields,
    variants: variants.variants,
    discriminator: variants.discriminator,
  }
}

function readParam(raw: Json, parameters: Record<string, Json>, schemas: Record<string, Json>): ParamView {
  const ref = refTail(raw.$ref)
  const source = ref && parameters[ref] ? parameters[ref] : raw
  const schema = asObject(source.schema)
  return {
    name: asString(source.name) || ref || 'parameter',
    in: asString(source.in) || 'query',
    required: source.required === true,
    description: asString(source.description),
    typeLabel: typeLabelOf(schema, schemas),
    refName: ref,
    nullable: schema?.nullable === true,
    constraints: mergedConstraints(schema, schemas),
    enumValues: enumValues(schema, schemas),
  }
}

function readResponse(
  status: string,
  raw: Json,
  responses: Record<string, Json>,
  schemas: Record<string, Json>,
): ResponseView {
  const ref = refTail(raw.$ref)
  const source = ref && responses[ref] ? responses[ref] : raw
  const content = asObject(asObject(source.content)?.['application/json'])
  const schemaRaw = asObject(content?.schema)
  const schema = schemaRaw ? readSchema(schemaRaw, schemas, 0, new Set()) : undefined
  return {
    status,
    description: asString(source.description),
    refName: ref,
    schemaName: schema?.refName || schema?.name,
    schema,
    example: content?.example,
  }
}

function statusRank(status: string): number {
  const numeric = Number(status)
  if (Number.isNaN(numeric)) return 999
  return numeric
}

export function parseSpec(source: string): SpecModel {
  const doc = asObject(parse(source)) || {}
  const info = asObject(doc.info) || {}
  const components = asObject(doc.components) || {}
  const schemas = (asObject(components.schemas) || {}) as Record<string, Json>
  const parameters = (asObject(components.parameters) || {}) as Record<string, Json>
  const responses = (asObject(components.responses) || {}) as Record<string, Json>
  const tagDocs = new Map<string, string>()
  const tags = Array.isArray(doc.tags)
    ? doc.tags.flatMap((tag) => {
        const item = asObject(tag)
        if (!item || typeof item.name !== 'string') return []
        tagDocs.set(item.name, asString(item.description))
        return [{ name: item.name, description: asString(item.description) }]
      })
    : []

  const operations: OperationView[] = []
  const paths = asObject(doc.paths) || {}
  for (const [path, pathValue] of Object.entries(paths)) {
    const pathItem = asObject(pathValue) || {}
    const pathParams = Array.isArray(pathItem.parameters) ? pathItem.parameters.map(asObject).filter((item): item is Json => Boolean(item)) : []
    for (const method of METHODS) {
      const operation = asObject(pathItem[method])
      if (!operation) continue
      const opParams = Array.isArray(operation.parameters)
        ? operation.parameters.map(asObject).filter((item): item is Json => Boolean(item))
        : []
      const tag = Array.isArray(operation.tags) && typeof operation.tags[0] === 'string' ? operation.tags[0] : 'Other'
      if (!tagDocs.has(tag)) {
        tagDocs.set(tag, '')
        tags.push({ name: tag, description: '' })
      }
      const responseMap = asObject(operation.responses) || {}
      operations.push({
        id: `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase(),
        path,
        tag,
        operationId: asString(operation.operationId),
        summary: asString(operation.summary),
        description: asString(operation.description),
        parameters: [...pathParams, ...opParams].map((parameter) => readParam(parameter, parameters, schemas)),
        responses: Object.entries(responseMap)
          .map(([status, value]) => readResponse(status, asObject(value) || {}, responses, schemas))
          .sort((a, b) => statusRank(a.status) - statusRank(b.status)),
      })
    }
  }

  const security = Array.isArray(doc.security)
    ? [...new Set(doc.security.flatMap((item) => Object.keys(asObject(item) || {})))]
    : []
  const servers = Array.isArray(doc.servers)
    ? doc.servers.flatMap((item) => {
        const url = asObject(item)?.url
        return typeof url === 'string' ? [url] : []
      })
    : []

  return {
    title: asString(info.title) || 'API',
    version: asString(info.version),
    description: asString(info.description),
    servers,
    security,
    tags,
    operations,
    schemas: Object.keys(schemas)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({
        name,
        node: readSchema(schemas[name], schemas, 0, new Set([name])),
      })),
  }
}
