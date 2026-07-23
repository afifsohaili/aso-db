import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { $fetch } from '@nuxt/test-utils/e2e'
import { setupE2E } from './utils'
import { assertWriteAllowed, READONLY_ERROR_MESSAGE } from '../../server/utils/update'
import pg from 'pg'

const TEST_SCHEMA = 'tables_update_test'
const TEST_TABLE = 'items'
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/asodb_test'

describe('POST /api/tables/update', async () => {
  const pool = new pg.Pool({
    connectionString: TEST_DATABASE_URL,
  })

  await setupE2E({
    nuxtConfig: {
      runtimeConfig: {
        databaseUrl: TEST_DATABASE_URL,
        public: {
          isReadOnly: false,
        },
      },
      nitro: {
        database: {
          default: {
            connector: 'sqlite',
            options: { name: ':memory:' },
          },
        },
      },
    },
  })

  beforeAll(async () => {
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS ${TEST_SCHEMA};
      DROP TABLE IF EXISTS ${TEST_SCHEMA}.${TEST_TABLE} CASCADE;
      CREATE TABLE ${TEST_SCHEMA}.${TEST_TABLE} (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO ${TEST_SCHEMA}.${TEST_TABLE} (name, quantity) VALUES ('alice', 10);
      INSERT INTO ${TEST_SCHEMA}.${TEST_TABLE} (name, quantity) VALUES ('bob', 20);
      INSERT INTO ${TEST_SCHEMA}.${TEST_TABLE} (name, quantity) VALUES ('charlie', 30);
    `)
  })

  afterAll(async () => {
    await pool.query(`
      DROP TABLE IF EXISTS ${TEST_SCHEMA}.${TEST_TABLE} CASCADE;
      DROP SCHEMA IF EXISTS ${TEST_SCHEMA} CASCADE;
    `)
    await pool.end()
  })

  it('updates rows successfully and returns response shape', async () => {
    const res = await $fetch('/api/tables/update', {
      method: 'POST',
      body: {
        updates: [
          { schema: TEST_SCHEMA, table: TEST_TABLE, pkValues: { id: 1 }, changes: { name: 'alice-updated', quantity: 100 } },
          { schema: TEST_SCHEMA, table: TEST_TABLE, pkValues: { id: 2 }, changes: { name: 'bob-updated' } },
        ],
      },
    })

    expect(res.success).toBe(true)
    expect(res.updated).toBe(2)
    expect(res.results).toHaveLength(2)
    expect(res.results[0].rowAffected).toBe(1)
    expect(res.results[0].error).toBeUndefined()
    expect(res.results[1].rowAffected).toBe(1)
    expect(res.results[1].error).toBeUndefined()

    const rows = await pool.query(`SELECT * FROM ${TEST_SCHEMA}.${TEST_TABLE} ORDER BY id`)
    expect(rows.rows).toHaveLength(3)
    expect(rows.rows[0].name).toBe('alice-updated')
    expect(rows.rows[0].quantity).toBe(100)
    expect(rows.rows[1].name).toBe('bob-updated')
    expect(rows.rows[2].name).toBe('charlie')
  })

  it('rolls back atomically when one update targets a non-existent PK', async () => {
    const res = await $fetch('/api/tables/update', {
      method: 'POST',
      body: {
        updates: [
          { schema: TEST_SCHEMA, table: TEST_TABLE, pkValues: { id: 1 }, changes: { name: 'should-not-apply' } },
          { schema: TEST_SCHEMA, table: TEST_TABLE, pkValues: { id: 99999 }, changes: { name: 'missing' } },
        ],
      },
    })

    expect(res.success).toBe(false)
    expect(res.updated).toBe(0)
    expect(res.results).toHaveLength(2)
    expect(res.results[0].rowAffected).toBe(1)
    expect(res.results[1].rowAffected).toBe(0)
    expect(res.results[1].error).toMatch(/Expected to update 1 row/)

    const rows = await pool.query(`SELECT * FROM ${TEST_SCHEMA}.${TEST_TABLE} ORDER BY id`)
    expect(rows.rows).toHaveLength(3)
    expect(rows.rows[0].name).toBe('alice-updated')
    expect(rows.rows[1].name).toBe('bob-updated')
    expect(rows.rows[2].name).toBe('charlie')
  })

  it('rejects invalid request body with 400', async () => {
    try {
      await $fetch('/api/tables/update', {
        method: 'POST',
        body: { updates: [] },
      })
      expect.fail('Should have thrown')
    }
    catch (err: any) {
      expect(err.statusCode).toBe(400)
    }
  })

  it('rejects invalid preview request with 400', async () => {
    try {
      await $fetch('/api/tables/update/preview', {
        method: 'POST',
        body: { updates: [] },
      })
      expect.fail('Should have thrown')
    }
    catch (err: any) {
      expect(err.statusCode).toBe(400)
    }
  })

  it('returns preview SQL and params without executing', async () => {
    const res = await $fetch('/api/tables/update/preview', {
      method: 'POST',
      body: {
        updates: [
          { schema: TEST_SCHEMA, table: TEST_TABLE, pkValues: { id: 1 }, changes: { name: 'preview-test', quantity: 42 } },
        ],
      },
    })

    expect(res.sql).toHaveLength(1)
    expect(res.sql[0]).toBe(`UPDATE "${TEST_SCHEMA}"."${TEST_TABLE}" SET "name" = $1, "quantity" = $2 WHERE "id" = $3`)
    expect(res.params).toHaveLength(1)
    expect(res.params[0]).toEqual(['preview-test', 42, 1])

    const rows = await pool.query(`SELECT * FROM ${TEST_SCHEMA}.${TEST_TABLE} WHERE id = 1`)
    expect(rows.rows[0].name).toBe('alice-updated')
    expect(rows.rows[0].quantity).toBe(100)
  })

  it('blocks writes when runtime config is read-only', () => {
    expect(() => assertWriteAllowed({ public: { isReadOnly: true } })).toThrow()
    try {
      assertWriteAllowed({ public: { isReadOnly: true } })
    }
    catch (err: any) {
      expect(err.statusCode).toBe(403)
      expect(err.statusMessage).toBe(READONLY_ERROR_MESSAGE)
    }
    expect(() => assertWriteAllowed({ public: { isReadOnly: false } })).not.toThrow()
    expect(() => assertWriteAllowed({ public: {} })).not.toThrow()
  })
})
