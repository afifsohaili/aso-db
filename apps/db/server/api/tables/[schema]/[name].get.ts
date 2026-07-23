import type { Pool } from 'pg'
import { getPool, fetchTableStructure } from '../../../utils/db'
import type { FetchTableRecordsOptions, FetchTableRecordsResult, RelationInfo, TableStructure, FilterClause, FilterOperator } from '../../../../shared/types/table'

export interface FetchOptions extends FetchTableRecordsOptions {
  sort?: string | null
  order?: 'asc' | 'desc' | null
}

// Validate identifier to prevent SQL injection
function isValidIdentifier(name: string): boolean {
  // PostgreSQL identifiers can contain letters, digits, underscores, and dollar signs
  // Must start with a letter or underscore
  return /^[a-zA-Z_][a-zA-Z0-9_$]*$/.test(name)
}

// Validate sort column - can be "column" or "table.column"
function isValidSortColumn(name: string): boolean {
  const parts = name.split('.')
  if (parts.length === 1) return isValidIdentifier(parts[0])
  if (parts.length === 2) return isValidIdentifier(parts[0]) && isValidIdentifier(parts[1])
  return false
}

// Validate filter column - can be "column" or "table.column"
function isValidFilterColumn(name: string): boolean {
  return isValidSortColumn(name)
}

const VALID_OPERATORS: FilterOperator[] = [
  'eq', 'contains', 'starts_with', 'ends_with',
  'gt', 'lt', 'gte', 'lte',
  'is_true', 'is_false', 'is_null', 'is_not_null',
]

function isValidOperator(op: string): op is FilterOperator {
  return VALID_OPERATORS.includes(op as FilterOperator)
}

function parseFilters(filterParam: string | string[] | undefined): FilterClause[] {
  if (!filterParam) return []

  const filterStrings = Array.isArray(filterParam) ? filterParam : [filterParam]
  const filters: FilterClause[] = []

  for (const filterStr of filterStrings) {
    // Format: column:operator:value
    // For operators without values (is_null, is_not_null, is_true, is_false): column:operator
    const parts = filterStr.split(':')
    if (parts.length < 2) {
      throw createError({
        statusCode: 400,
        statusMessage: `Invalid filter format: ${filterStr}`,
      })
    }

    const column = parts[0]
    const operator = parts[1]

    if (!isValidFilterColumn(column)) {
      throw createError({
        statusCode: 400,
        statusMessage: `Invalid filter column: ${column}`,
      })
    }

    if (!isValidOperator(operator)) {
      throw createError({
        statusCode: 400,
        statusMessage: `Invalid filter operator: ${operator}`,
      })
    }

    // Operators that don't need a value
    const noValueOperators: FilterOperator[] = ['is_null', 'is_not_null', 'is_true', 'is_false']
    if (noValueOperators.includes(operator)) {
      filters.push({ column, operator })
    }
    else {
      // Reconstruct value (may contain colons)
      const value = parts.slice(2).join(':')
      if (value === undefined || value === '') {
        throw createError({
          statusCode: 400,
          statusMessage: `Filter operator ${operator} requires a value`,
        })
      }
      filters.push({ column, operator, value })
    }
  }

  return filters
}

function buildWhereClause(
  filters: FilterClause[],
  schema: string,
  tableName: string,
): { clause: string, values: (string | boolean | null)[] } {
  if (filters.length === 0) {
    return { clause: '', values: [] }
  }

  const conditions: string[] = []
  const values: (string | boolean | null)[] = []

  for (const filter of filters) {
    const { column, operator } = filter

    // Determine the fully qualified column name
    let qualifiedColumn: string
    if (column.includes('.')) {
      const [table, col] = column.split('.')
      qualifiedColumn = `"${schema}"."${table}"."${col}"`
    }
    else {
      qualifiedColumn = `"${schema}"."${tableName}"."${column}"`
    }

    switch (operator) {
      case 'eq':
        conditions.push(`${qualifiedColumn} = $${values.length + 1}`)
        values.push(filter.value!)
        break
      case 'contains':
        conditions.push(`${qualifiedColumn} ILIKE $${values.length + 1}`)
        values.push(`%${filter.value!}%`)
        break
      case 'starts_with':
        conditions.push(`${qualifiedColumn} ILIKE $${values.length + 1}`)
        values.push(`${filter.value!}%`)
        break
      case 'ends_with':
        conditions.push(`${qualifiedColumn} ILIKE $${values.length + 1}`)
        values.push(`%${filter.value!}`)
        break
      case 'gt':
        conditions.push(`${qualifiedColumn} > $${values.length + 1}`)
        values.push(filter.value!)
        break
      case 'lt':
        conditions.push(`${qualifiedColumn} < $${values.length + 1}`)
        values.push(filter.value!)
        break
      case 'gte':
        conditions.push(`${qualifiedColumn} >= $${values.length + 1}`)
        values.push(filter.value!)
        break
      case 'lte':
        conditions.push(`${qualifiedColumn} <= $${values.length + 1}`)
        values.push(filter.value!)
        break
      case 'is_true':
        conditions.push(`${qualifiedColumn} = true`)
        break
      case 'is_false':
        conditions.push(`${qualifiedColumn} = false`)
        break
      case 'is_null':
        conditions.push(`${qualifiedColumn} IS NULL`)
        break
      case 'is_not_null':
        conditions.push(`${qualifiedColumn} IS NOT NULL`)
        break
    }
  }

  return {
    clause: `WHERE ${conditions.join(' AND ')}`,
    values,
  }
}

interface JoinClause {
  tableSchema: string
  tableName: string
  joinSchema: string
  joinTable: string
  joinColumn: string
  targetColumn: string
  direction: 'outgoing' | 'incoming'
}

async function resolveJoins(
  poolInstance: Pool,
  schema: string,
  tableName: string,
  joinTables: string[],
): Promise<JoinClause[]> {
  const joins: JoinClause[] = []
  const joinedTables = [tableName]

  for (const joinTable of joinTables) {
    // Try to find relationship from any already-joined table to the new one
    let found = false

    for (const fromTable of [...joinedTables].reverse()) {
      // Check outgoing FK: fromTable -> joinTable
      const outgoingResult = await poolInstance.query<{
        column_name: string
        foreign_column_name: string
        foreign_table_name: string
      }>(`
        SELECT
          kcu.column_name,
          ccu.column_name AS foreign_column_name,
          ccu.table_name AS foreign_table_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage ccu
          ON tc.constraint_name = ccu.constraint_name
          AND tc.table_schema = ccu.table_schema
        WHERE tc.constraint_type = 'FOREIGN KEY'
          AND tc.table_schema = $1
          AND tc.table_name = $2
          AND ccu.table_name = $3
          AND ccu.table_schema = $1
      `, [schema, fromTable, joinTable])

      if (outgoingResult.rows.length > 0) {
        joins.push({
          tableSchema: schema,
          tableName: fromTable,
          joinSchema: schema,
          joinTable,
          joinColumn: outgoingResult.rows[0].column_name,
          targetColumn: outgoingResult.rows[0].foreign_column_name,
          direction: 'outgoing',
        })
        found = true
        break
      }

      // Check incoming FK: joinTable -> fromTable
      const incomingResult = await poolInstance.query<{
        column_name: string
        foreign_column_name: string
        foreign_table_name: string
      }>(`
        SELECT
          kcu.column_name,
          ccu.column_name AS foreign_column_name,
          ccu.table_name AS foreign_table_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage ccu
          ON tc.constraint_name = ccu.constraint_name
          AND tc.table_schema = ccu.table_schema
        WHERE tc.constraint_type = 'FOREIGN KEY'
          AND tc.table_schema = $1
          AND tc.table_name = $2
          AND ccu.table_name = $3
          AND ccu.table_schema = $1
      `, [schema, joinTable, fromTable])

      if (incomingResult.rows.length > 0) {
        joins.push({
          tableSchema: schema,
          tableName: joinTable,
          joinSchema: schema,
          joinTable: fromTable,
          joinColumn: incomingResult.rows[0].column_name,
          targetColumn: incomingResult.rows[0].foreign_column_name,
          direction: 'incoming',
        })
        found = true
        break
      }
    }

    if (!found) {
      throw createError({
        statusCode: 400,
        statusMessage: `Cannot join "${joinTable}" with "${joinedTables.join(', ')}" - no foreign key relationship found`,
      })
    }

    joinedTables.push(joinTable)
  }

  return joins
}

async function fetchTableRecords(
  poolInstance: Pool,
  options: FetchOptions & { joins?: string[], filters?: FilterClause[] },
): Promise<FetchTableRecordsResult> {
  const { schema, tableName, page, limit, sort, order, joins, filters } = options
  const offset = (page - 1) * limit

  // Resolve joins if provided
  const hasJoins = joins && joins.length > 0
  const joinClauses = hasJoins
    ? await resolveJoins(poolInstance, schema, tableName, joins)
    : []

  // Collect all tables in the query for column prefixing
  const allTables = hasJoins ? [tableName, ...(joins || [])] : [tableName]

  // Build column list with table prefixes (only when joining)
  let selectColumns = ''
  if (hasJoins) {
    for (const t of allTables) {
      const colResult = await poolInstance.query<{ column_name: string }>(`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = $2
        ORDER BY ordinal_position
      `, [schema, t])
      const cols = colResult.rows.map(r => `"${schema}"."${t}"."${r.column_name}" AS "${t}.${r.column_name}"`)
      selectColumns += (selectColumns ? ', ' : '') + cols.join(', ')
    }
  }
  else {
    selectColumns = '*'
  }

  // Build FROM + JOINs
  let fromClause = `FROM "${schema}"."${tableName}"`
  for (const join of joinClauses) {
    if (join.direction === 'outgoing') {
      fromClause += ` LEFT JOIN "${join.joinSchema}"."${join.joinTable}" ON "${join.tableSchema}"."${join.tableName}"."${join.joinColumn}" = "${join.joinSchema}"."${join.joinTable}"."${join.targetColumn}"`
    }
    else {
      fromClause += ` LEFT JOIN "${join.tableSchema}"."${join.tableName}" ON "${join.tableSchema}"."${join.tableName}"."${join.joinColumn}" = "${join.joinSchema}"."${join.joinTable}"."${join.targetColumn}"`
    }
  }

  // Build WHERE clause from filters
  const whereResult = buildWhereClause(filters || [], schema, tableName)

  // Get total count (respects filters, but preserves base table count when no filters)
  const countQuery = whereResult.clause
    ? `SELECT COUNT(*) as count ${fromClause} ${whereResult.clause}`
    : `SELECT COUNT(*) as count FROM "${schema}"."${tableName}"`
  const countResult = await poolInstance.query<{ count: string }>(
    countQuery,
    whereResult.clause ? whereResult.values : [],
  )
  const totalCount = Number.parseInt(countResult.rows[0].count, 10)

  // Build main query
  let query = `SELECT ${selectColumns} ${fromClause} ${whereResult.clause}`

  // Add sorting
  if (sort && order && isValidSortColumn(sort)) {
    const sortParts = sort.split('.')
    if (sortParts.length === 2) {
      // table.column format
      query += ` ORDER BY "${schema}"."${sortParts[0]}"."${sortParts[1]}" ${order.toUpperCase()}`
    } else {
      // plain column format - default to base table
      query += ` ORDER BY "${schema}"."${tableName}"."${sort}" ${order.toUpperCase()}`
    }
  }

  query += ` LIMIT $${whereResult.values.length + 1} OFFSET $${whereResult.values.length + 2}`

  // Get records with pagination
  const queryValues = [...whereResult.values, limit, offset]
  const recordsResult = await poolInstance.query<Record<string, unknown>>(
    query,
    queryValues,
  )

  // Get column names from first row
  let columns: string[] = []
  if (recordsResult.rows.length > 0) {
    columns = Object.keys(recordsResult.rows[0])
  }
  else {
    // Build from information_schema for all tables
    for (const t of allTables) {
      const colResult = await poolInstance.query<{ column_name: string }>(`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = $2
        ORDER BY ordinal_position
      `, [schema, t])
      if (hasJoins) {
        columns.push(...colResult.rows.map(r => `${t}.${r.column_name}`))
      }
      else {
        columns.push(...colResult.rows.map(r => r.column_name))
      }
    }
  }

  return {
    records: recordsResult.rows,
    totalCount,
    columns,
  }
}

export default defineEventHandler(async (event) => {
  const { schema, name } = getRouterParams(event)
  const { page = '1', limit = '50', sort, order, joins: joinsParam, filter: filterParam } = getQuery(event)

  // Validate identifiers
  if (!schema || !name || !isValidIdentifier(schema) || !isValidIdentifier(name)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid schema or table name',
    })
  }

  const tableName = name

  // Validate sort column if provided
  if (sort && !isValidSortColumn(sort as string)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid sort column',
    })
  }

  // Validate order if provided
  const validOrder = order === 'asc' || order === 'desc' ? order : null

  const pageNum = Math.max(1, Number.parseInt(page as string, 10))
  const limitNum = Math.min(200, Math.max(1, Number.parseInt(limit as string, 10)))

  // Parse joins parameter
  let joins: string[] | undefined
  if (joinsParam && typeof joinsParam === 'string') {
    joins = joinsParam.split(',').filter(Boolean)

    // Validate each join table name
    for (const jt of joins) {
      if (!isValidIdentifier(jt)) {
        throw createError({
          statusCode: 400,
          statusMessage: `Invalid join table name: ${jt}`,
        })
      }
    }

    // Note: max 3 joins (4 tables total) is enforced in the UI, not here
  }

  // Parse and validate filters
  let filters: FilterClause[]
  try {
    filters = parseFilters(filterParam as string | string[] | undefined)
  }
  catch (err: any) {
    if (err.statusCode) throw err
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid filter parameter',
    })
  }

  try {
    const poolInstance = getPool()

    // First verify the table exists
    const tableCheck = await poolInstance.query(`
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = $1 AND table_name = $2
    `, [schema, tableName])

    if (tableCheck.rows.length === 0) {
      throw createError({
        statusCode: 404,
        statusMessage: `Table "${schema}.${tableName}" not found`,
      })
    }

    const [result, structure] = await Promise.all([
      fetchTableRecords(poolInstance, {
        schema,
        tableName,
        page: pageNum,
        limit: limitNum,
        sort: sort as string | undefined,
        order: validOrder,
        joins,
        filters,
      }),
      fetchTableStructure(poolInstance, schema, tableName),
    ])

    const joinedStructures: Record<string, TableStructure> = {}
    if (joins && joins.length > 0) {
      for (const joinTable of joins) {
        joinedStructures[`${schema}.${joinTable}`] = await fetchTableStructure(poolInstance, schema, joinTable)
      }
    }

    return {
      ...result,
      structure,
      joinedStructures,
    }
  }
  catch (err: any) {
    console.error('Error fetching table records:', err)
    if (err.statusCode)
      throw err

    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to fetch table records',
    })
  }
})
