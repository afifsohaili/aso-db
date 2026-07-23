import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import TablePage from '~/pages/table/[schema]/[name].vue'

const mockStructure = {
  columns: [
    {
      name: 'id',
      type: 'int',
      nullable: false,
      defaultValue: null,
      constraints: ['PRIMARY KEY'],
      comment: null,
      isPrimaryKey: true,
      isForeignKey: false,
    },
    {
      name: 'email',
      type: 'text',
      nullable: true,
      defaultValue: null,
      constraints: [],
      comment: null,
      isPrimaryKey: false,
      isForeignKey: false,
    },
    {
      name: 'name',
      type: 'text',
      nullable: true,
      defaultValue: null,
      constraints: [],
      comment: null,
      isPrimaryKey: false,
      isForeignKey: false,
    },
  ],
  indexes: [],
  foreignKeys: [],
}

const mockTableData = {
  records: [{ id: 1, email: 'a@b.com', name: 'Alice' }],
  totalCount: 1,
  columns: ['id', 'email', 'name'],
  structure: mockStructure,
  joinedStructures: {},
}

const noPkTableData = {
  records: [{ email: 'a@b.com', name: 'Alice' }],
  totalCount: 1,
  columns: ['email', 'name'],
  structure: {
    columns: [
      {
        name: 'email',
        type: 'text',
        nullable: true,
        defaultValue: null,
        constraints: [],
        comment: null,
        isPrimaryKey: false,
        isForeignKey: false,
      },
      {
        name: 'name',
        type: 'text',
        nullable: true,
        defaultValue: null,
        constraints: [],
        comment: null,
        isPrimaryKey: false,
        isForeignKey: false,
      },
    ],
    indexes: [],
    foreignKeys: [],
  },
  joinedStructures: {},
}

const AppHeaderStub = defineComponent({
  template: '<div>AppHeader</div>',
})

const TableDetailStub = defineComponent({
  props: ['columns', 'records', 'isWriteMode', 'dirtyRows', 'columnInfo', 'sort', 'visibleColumns', 'activeFilters'],
  emits: ['update:sort', 'apply-filter', 'clear-filter', 'edit-row'],
  setup(props, { emit }) {
    return () => h('div', { 'data-testid': 'table-detail-stub' }, [
      h('button', {
        'data-testid': 'stub-edit-row',
        onClick: () => emit('edit-row', { rowKey: JSON.stringify({ id: 1 }), record: props.records[0] }),
      }, 'Edit'),
      h('div', { 'data-testid': 'stub-dirty-count' }, props.dirtyRows?.length ?? 0),
    ])
  },
})

const EditRowDialogStub = defineComponent({
  props: ['modelValue', 'record', 'columns', 'schema', 'tableName', 'structure', 'joinedStructures'],
  emits: ['update:modelValue', 'apply', 'cancel'],
  setup(props, { emit }) {
    return () => h('div', { 'data-testid': 'edit-row-dialog-stub' }, [
      h('button', {
        'data-testid': 'stub-apply',
        onClick: () => emit('apply', { changes: { name: 'Bob' }, originalValues: { name: 'Alice' } }),
      }, 'Apply'),
      h('button', {
        'data-testid': 'stub-cancel',
        onClick: () => emit('cancel'),
      }, 'Cancel'),
    ])
  },
})

const PaginationStub = defineComponent({ template: '<div>Pagination</div>' })
const TableStructureStub = defineComponent({ template: '<div>TableStructure</div>' })
const ColumnVisibilityDialogStub = defineComponent({ template: '<div>ColumnVisibilityDialog</div>' })
const JoinSuggestionsStub = defineComponent({ template: '<div>JoinSuggestions</div>' })
const CommandPaletteStub = defineComponent({ template: '<div>CommandPalette</div>' })

const configResponse = ref({ isReadOnly: false, host: 'localhost' })
const tableDataResponse = ref(mockTableData)

let endpointCleanups: (() => void)[] = []

async function mountTablePage(routePath = '/table/public/users') {
  const tableName = routePath.split('/').pop() || 'users'
  return await mountSuspended(TablePage, {
    route: {
      path: routePath,
      params: { schema: 'public', name: tableName },
      query: {},
    },
    global: {
      stubs: {
        AppHeader: AppHeaderStub,
        TableDetail: TableDetailStub,
        EditRowDialog: EditRowDialogStub,
        Pagination: PaginationStub,
        TableStructure: TableStructureStub,
        ColumnVisibilityDialog: ColumnVisibilityDialogStub,
        JoinSuggestions: JoinSuggestionsStub,
        CommandPalette: CommandPaletteStub,
      },
    },
  })
}

describe('TablePage edit flow', () => {
  beforeAll(() => {
    endpointCleanups = [
      registerEndpoint('/api/config', () => configResponse.value),
      registerEndpoint('/api/tables', () => ({ tables: [] })),
      registerEndpoint('/api/tables/public/users', () => tableDataResponse.value),
      registerEndpoint('/api/tables/public/no_pk_users', () => noPkTableData),
      registerEndpoint('/api/tables/public/users/relations', () => ({ relations: [] })),
      registerEndpoint('/api/tables/public/no_pk_users/relations', () => ({ relations: [] })),
    ]
  })

  afterAll(() => {
    for (const cleanup of endpointCleanups) {
      cleanup()
    }
    endpointCleanups = []
  })

  beforeEach(() => {
    configResponse.value = { isReadOnly: false, host: 'localhost' }
    tableDataResponse.value = mockTableData
  })

  it('shows the Save All Changes button when a dirty row exists', async () => {
    const wrapper = await mountTablePage()
    await flushPromises()
    await nextTick()

    // Initially no save button
    expect(wrapper.find('[data-testid="save-all-changes"]').exists()).toBe(false)

    // Emit edit-row from stub
    await wrapper.find('[data-testid="stub-edit-row"]').trigger('click')
    await flushPromises()
    await nextTick()

    // Apply changes from stub dialog
    await wrapper.find('[data-testid="stub-apply"]').trigger('click')
    await flushPromises()
    await nextTick()

    // Save button should appear with count
    const saveButton = wrapper.find('[data-testid="save-all-changes"]')
    expect(saveButton.exists()).toBe(true)
    expect(saveButton.text()).toContain('Save All Changes (1)')
  })

  it('shows no-PK alert when the table has no primary key and config allows writes', async () => {
    const wrapper = await mountTablePage('/table/public/no_pk_users')
    await flushPromises()
    await nextTick()

    const alert = wrapper.find('[data-testid="no-pk-alert"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('no primary key')
  })
})
