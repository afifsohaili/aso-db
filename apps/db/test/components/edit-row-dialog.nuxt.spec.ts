import { afterEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import EditRowDialog from '~/components/edit-row-dialog.vue'
import type { TableStructure } from '~/shared/types/table'

describe('EditRowDialog', () => {
  let wrapper: Awaited<ReturnType<typeof mountSuspended>> | null = null

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
  })

  const mockStructure: TableStructure = {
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
        isGenerated: true,
        generatedAlways: false,
      },
      {
        name: 'email',
        type: 'text',
        nullable: false,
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
      {
        name: 'is_active',
        type: 'boolean',
        nullable: false,
        defaultValue: null,
        constraints: [],
        comment: null,
        isPrimaryKey: false,
        isForeignKey: false,
      },
      {
        name: 'metadata',
        type: 'jsonb',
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

  const mockRecord = {
    id: 1,
    email: 'a@b.com',
    name: 'Alice',
    is_active: true,
    metadata: { foo: 'bar' },
  }

  const mockColumns = ['id', 'email', 'name', 'is_active', 'metadata']

  function mountDialog(props: Record<string, unknown> = {}) {
    return mountSuspended(EditRowDialog, {
      attachTo: document.body,
      props: {
        modelValue: true,
        record: mockRecord,
        columns: mockColumns,
        schema: 'public',
        tableName: 'users',
        structure: mockStructure,
        ...props,
      },
    })
  }

  function findByTestId(testId: string): DOMWrapper<HTMLElement> {
    const element = document.body.querySelector(`[data-testid="${testId}"]`)
    if (!element) throw new Error(`Element with data-testid="${testId}" not found`)
    return new DOMWrapper(element as HTMLElement)
  }

  it('opens when modelValue is true', async () => {
    wrapper = await mountDialog()
    await flushPromises()
    expect(document.body.textContent).toContain('Edit row')
  })

  it('renders a text input for a text column', async () => {
    wrapper = await mountDialog()
    await flushPromises()
    expect(findByTestId('edit-row-input-email').exists()).toBe(true)
  })

  it('renders a checkbox for a boolean column', async () => {
    wrapper = await mountDialog()
    await flushPromises()
    const checkbox = findByTestId('edit-row-checkbox-is_active')
    expect(checkbox.exists()).toBe(true)
    expect(checkbox.find('[data-state="checked"]').exists()).toBe(true)
  })

  it('renders the PK column as read-only text', async () => {
    wrapper = await mountDialog()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="edit-row-input-id"]')).toBeNull()
    expect(document.body.textContent).toContain('1')
  })

  it('renders a "Set to null" checkbox for a nullable column', async () => {
    wrapper = await mountDialog()
    await flushPromises()
    expect(findByTestId('edit-row-null-name').exists()).toBe(true)
    expect(document.body.textContent).toContain('Set to null')
  })

  it('emits apply with changed values when clicking Apply Changes', async () => {
    wrapper = await mountDialog()
    await flushPromises()

    await findByTestId('edit-row-input-name').setValue('Bob')
    await flushPromises()

    await findByTestId('edit-row-apply').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('apply')).toHaveLength(1)
    const payload = wrapper.emitted('apply')![0][0] as { changes: Record<string, unknown>, originalValues: Record<string, unknown> }
    expect(payload.changes).toEqual({ name: 'Bob' })
    expect(payload.originalValues).toEqual({ name: 'Alice' })
  })

  it('shows an error for invalid JSON in a JSON column', async () => {
    wrapper = await mountDialog()
    await flushPromises()

    const textarea = findByTestId('edit-row-input-metadata')
    await textarea.setValue('not valid json')
    await flushPromises()
    await textarea.trigger('blur')
    await flushPromises()

    expect(document.body.textContent).toContain('Invalid JSON')
  })

  it('emits cancel and closes the dialog when clicking Cancel', async () => {
    wrapper = await mountDialog()
    await flushPromises()

    await findByTestId('edit-row-cancel').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
    expect(wrapper.emitted('update:modelValue')![0]).toEqual([false])
  })

  it('disables joined columns and shows a message when the joined PK is null', async () => {
    const joinedStructure: TableStructure = {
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
          isGenerated: false,
          generatedAlways: false,
        },
        {
          name: 'bio',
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

    wrapper = await mountDialog({
      columns: ['id', 'email', 'profiles.bio'],
      joinedStructures: {
        'public.profiles': joinedStructure,
      },
      record: {
        id: 1,
        email: 'a@b.com',
        'profiles.id': null,
        'profiles.bio': null,
      },
    })
    await flushPromises()

    expect(document.body.textContent).toContain('profiles')
    expect(document.body.textContent).toContain('No related record exists for this row')
    const input = findByTestId('edit-row-input-profiles.bio').element as HTMLInputElement
    expect(input.disabled).toBe(true)
  })
})
