# Column Filtering Feature Plan

## Status: COMPLETE

## Overview
Add per-column filtering capability to the table data view in `apps/db`. Users can click a filter icon on any column header to open a popover with filter options. Filters are applied server-side and synced to the URL.

## Architecture Decision
- **UI Pattern:** Popover per column (Option B)
- **Filter Logic:** Server-side via SQL WHERE clauses
- **State Management:** URL-driven (consistent with existing sort/joins/cols pattern)

## Filter Operators by Type

| Type | Operators |
|------|-----------|
| Text / Varchar | `eq`, `contains`, `starts_with`, `ends_with`, `is_null`, `is_not_null` |
| Number / Integer / Bigint | `eq`, `gt`, `lt`, `gte`, `lte`, `is_null`, `is_not_null` |
| Boolean | `is_true`, `is_false`, `is_null` |
| Date / Timestamp | `eq`, `gt`, `lt`, `gte`, `lte`, `is_null`, `is_not_null` |
| All | `clear` (remove filter) |

## URL Serialization
Filters encoded as repeated query param: `?filter=column:op:value`
- Examples:
  - `?filter=email:contains:hello`
  - `?filter=status:eq:active`
  - `?filter=age:gt:18`
  - `?filter=deleted_at:is_null` (no value needed)

## Files Changed

| File | Change |
|------|--------|
| `apps/db/shared/types/table.ts` | Added `FilterOperator`, `FilterClause`, `ActiveFilters` types; added `filters` to `FetchTableRecordsOptions` |
| `apps/db/server/api/tables/[schema]/[name].get.ts` | Parse `filter` query param; validate columns/operators; inject WHERE clauses; COUNT respects filters but preserves base table count when no filters |
| `apps/db/app/components/column-filter-popover.vue` | **New** - Popover with operator select + value input + clear button. Type-aware operators |
| `apps/db/app/components/table-detail.vue` | Added filter icon to headers; emits `apply-filter` and `clear-filter` events; shows active filter indicator (`text-primary`) |
| `apps/db/app/pages/table/[schema]/[name].vue` | Added `activeFilters` computed from URL; `applyFilter`/`clearFilter` functions; filter query in fetch URL; resets page/filters on table change |
| `apps/db/test/e2e/table-api-filtering.spec.ts` | **New** - 15 E2E tests covering all operators, multiple filters, pagination, validation |
| `apps/db/test/components/table-detail-filter.nuxt.spec.ts` | **New** - 5 component tests for filter icon, active state, popover |

## Differences from Original Plan
1. **COUNT behavior:** Instead of always applying filters to COUNT, we preserve the original base-table-only count when there are no filters. This maintains correct pagination with joins. When filters are present, COUNT includes the WHERE clause.
2. **Event naming:** TableDetail emits `apply-filter` and `clear-filter` instead of `update:filter`.
3. **No global filter bar:** Stuck with per-column popover only; no active filter summary bar above table (could be added later).

## Test Results
- E2E API tests: 15/15 passing
- Component tests: 5/5 passing
- Pre-existing failures in other tests (schema drop conflicts, VueJsonPretty modal, pagination options) unaffected

## Risks / Considerations
- Joins + filtering: column names may be prefixed (e.g. `users.email`). Filter WHERE clauses handle qualified names.
- Text `LIKE '%value%'` can be slow on large tables. Acceptable for admin tool.
- Special characters in filter values are properly SQL-parameterized.
- COUNT with joins + filters may overcount if joined rows duplicate base rows. Distinct count subquery could be added if needed.
