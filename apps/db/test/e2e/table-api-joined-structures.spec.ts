import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetch } from '@nuxt/test-utils/e2e'
import { setupE2E } from './utils'
import { Pool } from 'pg'

describe('GET /api/tables/:schema/:name joined structures', async () => {
  const started = await setupE2E()
  let pool: Pool

  beforeAll(async () => {
    pool = new Pool({
      connectionString: process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/asodb_test',
    })

    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS joined_structures_test;
      DROP TABLE IF EXISTS joined_structures_test.profiles CASCADE;
      DROP TABLE IF EXISTS joined_structures_test.users CASCADE;

      CREATE TABLE joined_structures_test.users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) NOT NULL UNIQUE
      );

      CREATE TABLE joined_structures_test.profiles (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL REFERENCES joined_structures_test.users(id),
        display_name VARCHAR(255) NOT NULL
      );

      INSERT INTO joined_structures_test.users (email) VALUES ('alice@example.com');
      INSERT INTO joined_structures_test.profiles (user_id, display_name) VALUES (1, 'Alice Profile');
    `)
  })

  afterAll(async () => {
    await pool.query(`
      DROP TABLE IF EXISTS joined_structures_test.profiles CASCADE;
      DROP TABLE IF EXISTS joined_structures_test.users CASCADE;
      DROP SCHEMA IF EXISTS joined_structures_test CASCADE;
    `)
    await pool.end()
  })

  it('returns base structure and joinedStructures for a valid join', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/joined_structures_test/users?joins=profiles')
    expect(res.status).toBe(200)

    const body = await res.json()

    // Base structure remains intact
    expect(body.structure).toBeDefined()
    expect(body.structure.columns).toBeDefined()
    expect(Array.isArray(body.structure.columns)).toBe(true)

    const userIdCol = body.structure.columns.find((c: any) => c.name === 'id')
    expect(userIdCol).toBeDefined()
    expect(userIdCol.isPrimaryKey).toBe(true)

    const userEmailCol = body.structure.columns.find((c: any) => c.name === 'email')
    expect(userEmailCol).toBeDefined()

    // Joined structures present and keyed by schema.table
    expect(body.joinedStructures).toBeDefined()
    expect(body.joinedStructures['joined_structures_test.profiles']).toBeDefined()

    const profilesStructure = body.joinedStructures['joined_structures_test.profiles']
    expect(profilesStructure.columns).toBeDefined()
    expect(Array.isArray(profilesStructure.columns)).toBe(true)

    const profileIdCol = profilesStructure.columns.find((c: any) => c.name === 'id')
    expect(profileIdCol).toBeDefined()
    expect(profileIdCol.isPrimaryKey).toBe(true)

    const profileUserIdCol = profilesStructure.columns.find((c: any) => c.name === 'user_id')
    expect(profileUserIdCol).toBeDefined()
    expect(profileUserIdCol.isForeignKey).toBe(true)
    expect(profileUserIdCol.foreignKey.referencedTable).toBe('users')

    const profileDisplayNameCol = profilesStructure.columns.find((c: any) => c.name === 'display_name')
    expect(profileDisplayNameCol).toBeDefined()

    // Records and columns should be prefixed
    expect(body.columns).toContain('users.id')
    expect(body.columns).toContain('profiles.id')
    expect(body.columns).toContain('profiles.user_id')
    expect(body.columns).toContain('profiles.display_name')
  })

  it('returns joinedStructures as empty object when no joins are requested', { timeout: 15000 }, async () => {
    const res = await fetch('/api/tables/joined_structures_test/users')
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.structure).toBeDefined()
    expect(body.joinedStructures).toEqual({})
  })
})
