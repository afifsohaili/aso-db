import { describe, expect, it } from 'vitest'
import { fetch } from '@nuxt/test-utils/e2e'
import { setupE2E } from './utils'

describe('removed AI routes', async () => {
  await setupE2E()

  it('returns 404 for AI config', async () => {
    const res = await fetch('/api/ai/config')
    expect(res.status).toBe(404)
  })

  it('returns 404 for AI schema', async () => {
    const res = await fetch('/api/ai/schema')
    expect(res.status).toBe(404)
  })

  it('returns 404 for AI autocomplete', async () => {
    const res = await fetch('/api/ai/autocomplete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sql: 'SELECT 1', cursorPosition: 8 }),
    })
    expect(res.status).toBe(404)
  })
})
