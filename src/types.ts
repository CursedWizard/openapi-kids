export type ChangeStatus = 'added' | 'modified' | 'removed'

export type ChangeKind =
  | 'summary'
  | 'description'
  | 'operationId'
  | 'tags'
  | 'parameter'
  | 'response'
  | 'requestBody'
  | 'security'
  | 'deprecated'
  | 'field'
  | 'schema'
  | 'required'
  | 'type'

export type PartChange = {
  kind: ChangeKind
  status: ChangeStatus
  name?: string
  ref?: string
  statusCode?: string
  before?: string
  after?: string
}

export type EndpointChange = {
  method: string
  path: string
  operationId: string
  tag: string
  summary: string
  status: ChangeStatus
  parts: PartChange[]
}

export type ComponentChange = {
  name: string
  status: ChangeStatus
  fieldCount: number
  parts: PartChange[]
}

export type HistoryCommit = {
  hash: string
  shortHash: string
  author: string
  email: string
  date: string
  subject: string
  additions: number
  deletions: number
  diff: string
  changes: {
    endpoints: EndpointChange[]
    schemas: ComponentChange[]
    parameters: ComponentChange[]
    responses: ComponentChange[]
  }
}

export type HistoryFile = {
  version: number
  specPath: string
  note?: string
  commits: HistoryCommit[]
}

export type VariantNode = {
  schemaName: string
  mapping?: string
}

export type FieldNode = {
  name: string
  required: boolean
  description: string
  typeLabel: string
  nullable: boolean
  refName?: string
  itemRefName?: string
  constraints: string[]
  enumValues: string[]
  fields: FieldNode[]
  variants: VariantNode[]
  discriminator?: string
}

export type SchemaNode = {
  name?: string
  refName?: string
  typeLabel: string
  description: string
  nullable: boolean
  constraints: string[]
  enumValues: string[]
  fields: FieldNode[]
  variants: VariantNode[]
  discriminator?: string
}

export type ParamView = {
  name: string
  in: string
  required: boolean
  description: string
  typeLabel: string
  refName?: string
  nullable: boolean
  constraints: string[]
  enumValues: string[]
}

export type ResponseView = {
  status: string
  description: string
  refName?: string
  schemaName?: string
  schema?: SchemaNode
  example?: unknown
}

export type OperationView = {
  id: string
  method: string
  path: string
  tag: string
  operationId: string
  summary: string
  description: string
  parameters: ParamView[]
  responses: ResponseView[]
}

export type SpecModel = {
  title: string
  version: string
  description: string
  servers: string[]
  security: string[]
  tags: { name: string; description: string }[]
  operations: OperationView[]
  schemas: { name: string; node: SchemaNode }[]
}
