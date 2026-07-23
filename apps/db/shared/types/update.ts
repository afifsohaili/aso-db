export interface UpdateOperation {
  schema: string
  table: string
  pkValues: Record<string, unknown>
  changes: Record<string, unknown>
}

export interface UpdateRequest {
  transaction: true
  updates: UpdateOperation[]
}

export interface UpdateOperationResult {
  schema: string
  table: string
  pkValues: Record<string, unknown>
  rowAffected: number
  error?: string
}

export interface UpdateResponse {
  success: boolean
  updated: number
  results: UpdateOperationResult[]
}

export interface UpdatePreviewRequest {
  updates: UpdateOperation[]
}

export interface UpdatePreviewResponse {
  sql: string
  params: unknown[][]
}

export interface DirtyRow {
  rowKey: string
  pkValues: Record<string, unknown>
  originalValues: Record<string, unknown>
  changes: Record<string, unknown>
  status: 'pending' | 'failed'
}
