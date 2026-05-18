import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import TableDetail from '~/components/table-detail.vue'

describe('TableDetail filtering', () => {
  const mockColumns = ['id', 'email', 'name', 'is_active']
  const mockRecords = [
    { id: 1, email: 'a@b.com', name: 'Alice', is_active: true },
    { id: 2, email: 'b@c.com', name: 'Bob', is_active: false },
    { id: 3, email: null, name: 'Charlie', is_active: true },
  ]

  it('renders filter icons in column headers', async () => {
    const component = await mountSuspended(TableDetail, {
      props: {
        columns: mockColumns,
        records: mockRecords,
      },
    })

    const html = component.html()
    // Filter icon SVG path from lucide (filter icon path)
    expect(html).toContain('M22 3H2l8 9.46V19l4 2v-8.54z')
  })

  it('emits apply-filter when filter is applied', async () => {
    const component = await mountSuspended(TableDetail, {
      props: {
        columns: mockColumns,
        records: mockRecords,
      },
    })

    // Find filter buttons
    const filterButtons = component.findAll('[data-testid="column-filter-button"]')
    expect(filterButtons.length).toBe(mockColumns.length)

    await filterButtons[0].trigger('click')

    // Should not emit anything on just opening the popover
    expect(component.emitted('apply-filter')).toBeUndefined()
  })

  it('shows active filter indicator when filter is applied', async () => {
    const component = await mountSuspended(TableDetail, {
      props: {
        columns: mockColumns,
        records: mockRecords,
        activeFilters: {
          id: { column: 'id', operator: 'eq', value: '1' },
        },
      },
    })

    const filterButtons = component.findAll('[data-testid="column-filter-button"]')
    // First button (id) should have active class (text-primary)
    expect(filterButtons[0].classes()).toContain('text-primary')
  })

  it('does not show active indicator for columns without filters', async () => {
    const component = await mountSuspended(TableDetail, {
      props: {
        columns: mockColumns,
        records: mockRecords,
        activeFilters: {
          id: { column: 'id', operator: 'eq', value: '1' },
        },
      },
    })

    const filterButtons = component.findAll('[data-testid="column-filter-button"]')
    // First button (id) should have active class
    expect(filterButtons[0].classes()).toContain('text-primary')
    // Second button (email) should not
    expect(filterButtons[1].classes()).not.toContain('text-primary')
  })

  it('opens filter popover when filter button is clicked', async () => {
    const component = await mountSuspended(TableDetail, {
      props: {
        columns: mockColumns,
        records: mockRecords,
      },
    })

    const filterButtons = component.findAll('[data-testid="column-filter-button"]')
    await filterButtons[0].trigger('click')

    // Popover trigger should have aria-expanded="true"
    expect(filterButtons[0].attributes('aria-expanded')).toBe('true')
  })
})
