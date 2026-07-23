import type { UpdatePreviewRequest, UpdatePreviewResponse } from '../../../../shared/types/update'
import { buildUpdatePreview, validateUpdateOperation } from '../../../utils/update'

function validatePreviewRequest(body: unknown): body is UpdatePreviewRequest {
  if (!body || typeof body !== 'object')
    return false

  const { updates } = body as Record<string, unknown>
  if (!Array.isArray(updates) || updates.length === 0)
    return false

  return updates.every(validateUpdateOperation)
}

export default defineEventHandler(async (event): Promise<UpdatePreviewResponse> => {
  const body = await readBody<UpdatePreviewRequest>(event)

  if (!validatePreviewRequest(body)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid request: updates must be a non-empty array and each operation must have non-empty schema, table, pkValues, and changes',
    })
  }

  return buildUpdatePreview(body.updates)
})
