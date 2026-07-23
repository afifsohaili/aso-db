# Plan: Allow Editing Column Values (Row Edit Modal + Dirty State)

## Current State

### Pages
- `/table/[schema]/[name].vue` — table data browsing with tabs (Data / Structure)
- `/query` — SQL editor (not in scope)
- `/home` — landing page

### Data Flow (Table Detail Page)

1. Page loads → fetches `/api/config` (write mode), `/api/tables/[schema]/[name]` (records + structure)
2. **`TableDetail` component** receives `columns`, `records`, `columnInfo`, `sort`, `visibleColumns`, `activeFilters` as props
3. User actions (sort, filter, paginate, toggle columns, join) → emit events → parent updates URL params → re-fetch
4. Cells render as: plain text, JSON modal (for objects), badges (booleans), italic `null`

### Key Files
| File | Role |
|------|------|
| `apps/db/app/pages/table/[schema]/[name].vue` | Page — fetches config, orchestrates dirty state, Save All, remote confirmation, route guard |
| `apps/db/app/components/table-detail.vue` | Table display — edit buttons, dirty highlighting, emits `edit-row` |
| `apps/db/app/components/edit-row-dialog.vue` | Row edit modal — type-aware inputs, grouped joined-table fields |
| `apps/db/server/api/tables/[schema]/[name].get.ts` | GET records with sort/filter/join/pagination + joined table structures |
| `apps/db/server/api/tables/update.post.ts` | POST — atomic batch row updates |
| `apps/db/server/api/tables/update/preview.post.ts` | POST — server-generated parameterized SQL preview |
| `apps/db/server/api/query/execute.post.ts` | POST — execute SQL with hardened read-only guard |
| `apps/db/server/api/config.get.ts` | GET — returns `isReadOnly`, host, port, database |
| `apps/db/shared/types/table.ts` | Types — `ColumnInfo`, `TableStructure`, `TableDataResponse` |
| `apps/db/shared/types/update.ts` | Types — `UpdateRequest`, `UpdateResponse`, `DirtyRow` |

### Write Mode
- Read-only by default; `--allow-write` CLI flag enables writes
- `config.public.isReadOnly` from `/api/config`
- `default_transaction_read_only=on` on PG pool in read-only mode
- `AppHeader` badge: "Read-only" (secondary) or "Write mode" (destructive)
- Execute endpoint blocks `INSERT/UPDATE/DELETE/CREATE/ALTER/DROP/TRUNCATE/MERGE/GRANT/REVOKE/COPY/CALL`

### Column Metadata Available
From `ColumnInfo` (via `data.structure.columns` for base table only):
- `name`, `type`, `nullable`, `defaultValue`
- `isPrimaryKey`, `isForeignKey` (with FK refs)
- `constraints` array

> **Note**: `fetchTableStructure` only returns info for the **base table**. For joined tables, we need separate structure fetches.

---

## UX Decisions (Confirmed from User)

### Option D: Row Edit Button → Modal Dialog (Dirty Rows + Batch Commit)

**Flow:**
1. Each row gets an edit button (pencil icon, visible only in write mode)
2. Click opens a modal with editable fields as a form
3. User modifies values, clicks save in the modal
4. Modal closes — the UPDATE does **NOT** execute yet
5. The row gets visually highlighted as "dirty" (pending/unsaved changes)
6. User can continue editing more rows
7. A "Save All" button commits all pending changes in one transaction
8. If DB is remote → show confirmation dialog with generated SQL before executing

**Key behaviors:**
- Edit button only in write mode
- Dirty rows visually distinct (e.g., yellow border)
- Row key based on PK values (handles compound PKs)
- Save All generates all UPDATEs, runs in one transaction
- Remote confirmation modal with SQL preview

---

## Issues Found During Review

### Issue 1: Read-Only Guard Bypass via Transaction Block ❗

The execute endpoint checks `isBlockedInReadOnly` by extracting the **first word**:
```js
const firstWord = normalized.split(' ')[0]?.toUpperCase()
return BLOCKED_KEYWORDS.has(firstWord)
```

If we send `BEGIN;\nUPDATE "t" SET "c" = 1 WHERE "id" = 1;\nCOMMIT;`:
- First word = `BEGIN` — **not** in `BLOCKED_KEYWORDS`
- The entire block passes the guard
- `client.query(stmt)` executes ALL statements including UPDATEs
- **Read-only guard is bypassed** in read-only mode

**Fix**: Either:
- **(a)** Don't use the execute endpoint for batch commits. Create a new endpoint (`/api/tables/batch-update`) that only works in write mode, uses parameterized queries, and handles transactions internally.
- **(b)** Modify the execute endpoint: When a `transaction` flag is set, manually parse out individual UPDATE statements and check each against `isBlockedInReadOnly`. But this is complex and the endpoint is designed as a general SQL runner.

**Recommendation**: **(a)** — dedicated endpoint. Cleaner, safer, and avoids polluting the generic execute endpoint.

### Issue 2: Client-Side SQL Generation = Injection Vector

Building `UPDATE "schema"."table" SET "col" = 'value' WHERE "pk" = 1` in JS with string concat:
- `O'Brien` → broken SQL
- Requires frontend-side escaping of all PG types (strings → `''`, nulls → `NULL`, booleans → `true`/`false`, numbers → no quotes, bytes → `\x...`)
- Any escaping bug = broken query or data corruption

**With a dedicated endpoint using parameterized queries**, these issues disappear:
```sql
UPDATE "schema"."table" SET "col1" = $1, "col2" = $2 WHERE "pk" = $3
```
Values passed separately → PG handles escaping.

### Issue 3: Tables Without Primary Keys

`UPDATE "table" SET "col" = 'val' WHERE ???` — no WHERE clause = updates ALL rows. Dangerous.

**Options:**
- Block editing entirely for tables with no PK
- Require user to explicitly confirm "UPDATE ALL ROWS" (risky)
- Show a warning

### Issue 4: LEFT JOIN Null Rows

With LEFT JOINs, some joined table columns are NULL (no matching row). Editing those and trying to UPDATE would fail — row doesn't exist. An INSERT would be needed instead.

**Options:**
- Disable editing of joined-table columns when the PK of that joined table is NULL
- Show a tooltip: "No related record exists"
- Future: implement INSERT-on-null for joined tables

### Issue 5: "Save" Button Name is Misleading

Modal has a "Save" button but it doesn't actually persist — just marks the row dirty. Users will expect the data to be written.

**Fix**: Name the modal button "Apply Changes" or "Stage Changes". Keep the toolbar button as "Save All Changes (N)".

### Issue 6: Dirty State Lost on Navigation

If user edits rows and navigates away or refreshes, all dirty state disappears.

**Fix**: Add `onBeforeRouteLeave` guard warning about unsaved changes.

---

## Backend Approach

### Recommended: New `PATCH /api/tables/update` Endpoint

Instead of shoehorning batch updates through the existing execute endpoint (which has the security bypass issue), create a dedicated endpoint:

```
PATCH /api/tables/update
Body: {
  transaction: true,
  updates: [
    { schema: "public", table: "users", pkValues: { id: 1 }, changes: { email: "a@b.com", name: "Alice" } },
    { schema: "public", table: "orders", pkValues: { id: 42 }, changes: { total: 99.99 } }
  ]
}
```

**Behavior:**
- Returns 403 if read-only mode
- Uses a single PG client connection
- `BEGIN` → for each update, parameterized `UPDATE` → `COMMIT`
- On any error: `ROLLBACK`, return error with details
- Returns: `{ success: boolean, updated: number, results: [{ table, rowAffected, error? }] }`

**Advantages:**
- No SQL injection (parameterized queries)
- No read-only guard bypass (explicit check)
- Clean, typed API
- Transaction is handled server-side
- No reliance on `node-sql-parser`

### Local vs Remote Confirmation
- **Localhost / 127.0.0.1 / Unix socket**: Execute immediately
- **Remote**: Show confirmation dialog with SQL preview + "Execute" / "Cancel"
- Detection: `/api/config` returns `host` field

---

## Implementation Plan

### Phase 1: Backend — New Update Endpoint
- Create `POST /api/tables/update`
- Accept structured update data (not raw SQL)
- Use parameterized queries
- Handle transactions (BEGIN/COMMIT/ROLLBACK)
- Check write mode, return 403 if read-only
- Return per-update results

### Phase 2: Frontend — Edit Row Modal Component
- New `EditRowDialog.vue`
- Props: record, columns, columnInfo, allTableStructures (for joins), isOpen
- Emits: `apply` (with changes), `cancel`
- Column-type-aware inputs:
  - Text → `<Input>`
  - Number → `<Input type="number">`
  - Boolean → `<Checkbox>`
  - JSON → `<Textarea>` with validation
  - null → "Set to null" checkbox
- When joins active: group fields by table, section headers

### Phase 3: Dirty Row State Management
- `dirtyRows` reactive state in the page
- Type: `DirtyRow = { rowKey, pkValues, changes, originalValues, status }`
- Pass dirty state to `TableDetail` for highlighting
- Edit button column in the table
- Row highlighting visual

### Phase 4: "Save All" + Batch Commit
- Toolbar button "Save All Changes (N)"
- Disabled when no dirty rows
- Calls `POST /api/tables/update` with all pending changes
- Handle success: refresh data, clear dirty state, toast
- Handle error: mark failed rows, show error

### Phase 5: Remote Confirmation
- Check if remote from `/api/config`
- Show modal with generated SQL preview
- "Execute" / "Cancel" buttons

### Phase 6: Safety Guards
- `onBeforeRouteLeave` warn about unsaved changes
- No-PK tables: disable editing, show tooltip
- Joined table null rows: disable editing for those columns

### Phase 7: Tests
- Component tests for `EditRowDialog`
- API test for `POST /api/tables/update`
- E2E test for full flow: edit → save → verify

---

## Resolved Decisions

| # | Question | Decision |
|---|----------|----------|
| 1 | Backend approach | **Dedicated `POST /api/tables/update`** — no reuse of the generic execute endpoint. |
| 2 | Batch commit semantics | **Atomic** — all-or-nothing transaction; any failure rolls back all pending changes. |
| 3 | Joined-table metadata | **Extend** the existing `GET /api/tables/:schema/:name` endpoint to return `joinedStructures: Record<string, TableStructure>`. |
| 4 | PK columns in edit modal | **Read-only** — displayed as plain text. |
| 5 | SQL preview for remote confirmation | **Server-generated parameterized SQL preview** via `POST /api/tables/update/preview`. |
| 6 | Concurrent updates | **Blind overwrite** — the first successful Save All wins. No optimistic locking for this iteration. |
| 7 | Read-only guard hardening | **Done now** as part of this work: hardened `execute.post.ts` against CTE mutations, `DO $$` blocks, transaction blocks, and `SELECT ... FOR UPDATE`. |
| 8 | No-PK tables | **Block editing entirely** and show a warning: "Editing is disabled because this table has no primary key." |
| 9 | Edit button placement | **Leftmost column** in the data table, visible only in write mode. |
| 10 | Modal primary action | **"Apply Changes"** (not "Save") to avoid implying immediate persistence. |

---

## Implementation Status

**Implemented and committed in four phases.**

### Phase 1: Backend ✅
- `apps/db/shared/types/update.ts` — new `UpdateRequest`, `UpdateResponse`, `UpdateOperation`, `UpdatePreviewRequest`, `UpdatePreviewResponse`, `DirtyRow`.
- `apps/db/shared/types/table.ts` — extended `ColumnInfo` with `isGenerated`/`generatedAlways`; added `TableDataResponse` with `joinedStructures`.
- `apps/db/server/api/tables/update.post.ts` — atomic batch updates, parameterized queries, 403 in read-only mode, per-row results.
- `apps/db/server/api/tables/update/preview.post.ts` — server-generated parameterized SQL preview.
- `apps/db/server/api/tables/[schema]/[name].get.ts` — returns `joinedStructures` for joined tables.
- `apps/db/server/api/query/execute.post.ts` — hardened read-only guard.
- `apps/db/server/utils/update.ts` — shared helper for building update SQL and parameters.

### Phase 2: Edit Row Dialog ✅
- `apps/db/app/components/edit-row-dialog.vue` — type-aware inputs (text, number, boolean, JSON), grouped joined-table fields, PK/generated read-only, nullable "Set to null" checkbox, JSON validation.
- `apps/db/app/components/ui/label/` — shadcn `Label` component used by the dialog.
- `apps/db/app/composables/useI18n.ts` — minimal local i18n helper for dialog labels.

### Phase 3: Dirty Row State in TableDetail ✅
- `apps/db/app/components/table-detail.vue` — edit button column, `dirtyRows` highlighting, `edit-row` emit with `rowKey` + `record`.

### Phase 4: Page Integration ✅
- `apps/db/app/pages/table/[schema]/[name].vue` — fetches `/api/config`, manages `dirtyRows`, opens dialog, applies changes, Save All (base-table only), remote confirmation modal, refresh on success, `onBeforeRouteLeave` guard, no-PK warning.

### Tests Added
- `apps/db/test/e2e/tables-update.post.spec.ts` (6 tests) — atomic batch, rollback, preview, validation, read-only guard.
- `apps/db/test/e2e/table-api-joined-structures.spec.ts` (2 tests) — joined structure metadata.
- `apps/db/test/e2e/query-execute-readonly.post.spec.ts` (13 tests) — hardened guard cases.
- `apps/db/test/components/edit-row-dialog.nuxt.spec.ts` (9 tests) — dialog inputs, validation, emits.
- `apps/db/test/components/table-detail.nuxt.spec.ts` (20 tests) — edit button, dirty highlighting, existing behavior preserved.
- `apps/db/test/components/table-page-edit.nuxt.spec.ts` (2 tests) — Save All button visibility, no-PK guard.

### Deviation Notes
- The endpoint is `POST` rather than the plan's original `PATCH` recommendation.
- Save All currently commits **only base-table columns**; joined-table columns are editable in the dialog but staged changes to them are ignored on commit. This avoids multi-table transactions and unsupported INSERT-on-null scenarios in the first iteration.
- The execute-endpoint guard was hardened beyond the original Issue 1 scope to close CTE/DO/transaction/FOR UPDATE bypasses.
- `onBeforeRouteLeave` produces a warning in component tests because the page is mounted outside `<router-view>`; it works correctly in the real Nuxt app.

---

## Open Questions

_None remaining — all implementation phases are complete and committed._
