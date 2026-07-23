import type { UpdateRequest, UpdateResponse, UpdateOperationResult } from '../../../shared/types/update'
import { getPool } from '../../utils/db'
import { assertWriteAllowed, buildUpdateSql, validateUpdateOperation } from '../../utils/update'

function validateUpdateRequest(body: unknown): body is UpdateRequest {
  if (!body || typeof body !== 'object')
    return false

  const { updates } = body as Record<string, unknown>
  if (!Array.isArray(updates) || updates.length === 0)
    return false

  return updates.every(validateUpdateOperation)
}

export default defineEventHandler(async (event): Promise<UpdateResponse> => {
  assertWriteAllowed(useRuntimeConfig())

  const body = await readBody<UpdateRequest>(event)

  if (!validateUpdateRequest(body)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid request: updates must be a non-empty array and each operation must have non-empty schema, table, pkValues, and changes',
    })
  }

  const pool = getPool()
  const client = await pool.connect()

  const results: UpdateOperationResult[] = []
  let allSuccess = true

  try {
    await client.query('BEGIN')

    for (const operation of body.updates) {
      const { schema, table, pkValues } = operation

      if (!allSuccess) {
        results.push({
          schema,
          table,
          pkValues,
          rowAffected: 0,
          error: 'Transaction rolled back due to previous failure',
        })
        continue
      }

      const { sql, params } = buildUpdateSql(operation)

      let rowAffected = 0
      let error: string | undefined

      try {
        const result = await client.query(sql, params)
        rowAffected = result.rowCount ?? 0
        if (rowAffected !== 1) {
          error = `Expected to update 1 row, but updated ${rowAffected} row(s)`
          allSuccess = false
        }
      }
      catch (err) {
        error = err instanceof Error ? err.message : String(err)
        allSuccess = false
      }

      results.push({ schema, table, pkValues, rowAffected, error })
    }

    if (allSuccess) {
      await client.query('COMMIT')
    }
    else {
      await client.query('ROLLBACK')
    }
  }
  catch (err) {
    try {
      await client.query('ROLLBACK')
    }
    catch {
      // ignore rollback errors
    }
    throw createError({
      statusCode: 500,
      statusMessage: err instanceof Error ? err.message : 'Failed to execute updates',
    })
  }
  finally {
    client.release()
  }

  return {
    success: allSuccess,
    updated: allSuccess ? results.length : 0,
    results,
  }
})
