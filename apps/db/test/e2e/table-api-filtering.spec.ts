import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetch } from '@nuxt/test-utils/e2e'
import { setupE2E } from './utils'
import { Pool } from 'pg'

describe('table api with filtering', async () => {
  const started = await setupE2E()
  let pool: Pool

  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/asodb_test' })

    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS filter_test;
      DROP TABLE IF EXISTS filter_test.items CASCADE;

      CREATE TABLE filter_test.items (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        quantity INTEGER NOT NULL,
        price DECIMAL(10,2),
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP,
        metadata JSONB
      );

      INSERT INTO filter_test.items (name, description, quantity, price, is_active, created_at, metadata) VALUES
        ('Apple', 'Red fruit', 10, 1.50, true, '2024-01-15 10:00:00', '{"tags": ["fruit"]}'),
        ('Banana', 'Yellow fruit', 5, 0.75, true, '2024-02-20 14:30:00', '{"tags": ["fruit"]}'),
        ('Carrot', 'Orange vegetable', 20, 0.50, false, '2024-03-10 09:00:00', '{"tags": ["vegetable"]}'),
        ('Date', NULL, 3, 2.00, true, '2024-04-05 16:45:00', NULL),
        ('Eggplant', 'Purple vegetable', 8, 1.25, false, '2024-05-12 11:20:00', '{"tags": ["vegetable"]}');
    `)
  })

  afterAll(async () => {
    await pool.query(`
      DROP TABLE IF EXISTS filter_test.items CASCADE;
      DROP SCHEMA IF EXISTS filter_test CASCADE;
    `)
    await pool.end()
  })

  it('returns all records without filters', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(5)
    expect(json.totalCount).toBe(5)
  })

  it('filters by text equals', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=name:eq:Apple')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(1)
    expect(json.records[0].name).toBe('Apple')
    expect(json.totalCount).toBe(1)
  })

  it('filters by text contains', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=description:contains:fruit')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(2)
    expect(json.records.map((r: any) => r.name)).toContain('Apple')
    expect(json.records.map((r: any) => r.name)).toContain('Banana')
    expect(json.totalCount).toBe(2)
  })

  it('filters by text starts_with', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=name:starts_with:A')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(1)
    expect(json.records[0].name).toBe('Apple')
    expect(json.totalCount).toBe(1)
  })

  it('filters by text ends_with', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=name:ends_with:e')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(2)
    expect(json.records.map((r: any) => r.name)).toContain('Apple')
    expect(json.records.map((r: any) => r.name)).toContain('Date')
    expect(json.totalCount).toBe(2)
  })

  it('filters by integer greater than', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=quantity:gt:8')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(2)
    expect(json.records.map((r: any) => r.name)).toContain('Apple')
    expect(json.records.map((r: any) => r.name)).toContain('Carrot')
    expect(json.totalCount).toBe(2)
  })

  it('filters by integer less than or equal', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=quantity:lte:5')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(2)
    expect(json.records.map((r: any) => r.name)).toContain('Banana')
    expect(json.records.map((r: any) => r.name)).toContain('Date')
    expect(json.totalCount).toBe(2)
  })

  it('filters by boolean is_true', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=is_active:is_true')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(3)
    expect(json.records.every((r: any) => r.is_active === true)).toBe(true)
    expect(json.totalCount).toBe(3)
  })

  it('filters by boolean is_false', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=is_active:is_false')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(2)
    expect(json.records.every((r: any) => r.is_active === false)).toBe(true)
    expect(json.totalCount).toBe(2)
  })

  it('filters by is_null', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=description:is_null')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(1)
    expect(json.records[0].name).toBe('Date')
    expect(json.records[0].description).toBeNull()
    expect(json.totalCount).toBe(1)
  })

  it('filters by is_not_null', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=description:is_not_null')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(4)
    expect(json.records.every((r: any) => r.description !== null)).toBe(true)
    expect(json.totalCount).toBe(4)
  })

  it('applies multiple filters (AND logic)', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=is_active:is_true&filter=quantity:gt:5')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(1)
    expect(json.records[0].name).toBe('Apple')
    expect(json.totalCount).toBe(1)
  })

  it('filters work with pagination', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=is_active:is_true&limit=2&page=1')
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.records).toHaveLength(2)
    expect(json.totalCount).toBe(3)
  })

  it('returns 400 for invalid column name in filter', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=invalid;drop:eq:test')
    expect(res.status).toBe(400)
  })

  it('returns 400 for invalid operator', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/filter_test/items?filter=name:invalid_op:test')
    expect(res.status).toBe(400)
  })
})
