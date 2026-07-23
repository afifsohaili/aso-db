import { createError } from 'h3'
import type { UpdateOperation, UpdatePreviewResponse } from '../../shared/types/update'

const IDENTIFIER_REGEX = /^[a-zA-Z_][a-zA-Z0-9_$]*$/

export const READONLY_ERROR_MESSAGE = 'Write queries are disabled in read-only mode. Run the CLI with --allow-write to enable them.'

export function assertWriteAllowed(config: { public: { isReadOnly?: boolean } }): void {
  if (config.public.isReadOnly) {
    throw createError({
      statusCode: 403,
      statusMessage: READONLY_ERROR_MESSAGE,
    })
  }
}

export function isValidIdentifier(name: string): boolean {
  return IDENTIFIER_REGEX.test(name)
}

export function validateUpdateOperation(op: unknown): op is UpdateOperation {
  if (!op || typeof op !== 'object')
    return false

  const { schema, table, pkValues, changes } = op as Record<string, unknown>

  if (typeof schema !== 'string' || schema.trim() === '' || !isValidIdentifier(schema))
    return false
  if (typeof table !== 'string' || table.trim() === '' || !isValidIdentifier(table))
    return false
  if (!pkValues || typeof pkValues !== 'object' || Array.isArray(pkValues) || Object.keys(pkValues).length === 0)
    return false
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) || Object.keys(changes).length === 0)
    return false

  for (const key of Object.keys(pkValues)) {
    if (!isValidIdentifier(key))
      return false
  }
  for (const key of Object.keys(changes)) {
    if (!isValidIdentifier(key))
      return false
  }

  return true
}

export function buildUpdateSql(operation: UpdateOperation): { sql: string, params: unknown[] } {
  const { schema, table, pkValues, changes } = operation
  const changeKeys = Object.keys(changes)
  const pkKeys = Object.keys(pkValues)

  const setParts = changeKeys.map((key, index) => `"${key}" = $${index + 1}`)
  const whereParts = pkKeys.map((key, index) => `"${key}" = $${changeKeys.length + index + 1}`)

  const sql = `UPDATE "${schema}"."${table}" SET ${setParts.join(', ')} WHERE ${whereParts.join(' AND ')}`
  const params = [...changeKeys.map(k => changes[k]), ...pkKeys.map(k => pkValues[k])]

  return { sql, params }
}

export function buildUpdatePreview(operations: UpdateOperation[]): UpdatePreviewResponse {
  const sql: string[] = []
  const params: unknown[][] = []

  for (const operation of operations) {
    const { sql: statement, params: parameters } = buildUpdateSql(operation)
    sql.push(statement)
    params.push(parameters)
  }

  return { sql, params }
}
