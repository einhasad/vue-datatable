import { describe, it, expect } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { Grid, GridTable, GridSearch, PagePagination, ArrayDataProvider, InMemoryStateProvider, InMemoryRowStateProvider } from '../src/index'
import type { Column } from '../src/index'

interface Person {
  id: number
  uuid: string
  name: string
  age: number
  children?: Person[]
}

const people: Person[] = [
  { id: 10, uuid: 'u-10', name: 'Alice', age: 30 },
  { id: 20, uuid: 'u-20', name: 'Bob', age: 40 },
]

const columns: Column<Person>[] = [
  { key: 'name', label: 'Name', sort: 'name', filter: { name: 'name', type: 'text' }, footer: () => 'names' },
  { label: 'Age', value: person => person.age, sort: 'age_years' },
  { label: 'Actions', value: () => 'edit' },
]

describe('PagePagination test hooks', () => {
  function pager(currentPage: number): ReturnType<typeof mount> {
    return mount(PagePagination, {
      props: { currentPage, totalPages: 4, totalItems: 40, itemsPerPage: 10, showSummary: true },
    }) as ReturnType<typeof mount>
  }

  it('marks prev, next, every page button and the summary with data-qa', () => {
    const wrapper = pager(2)

    expect(wrapper.get('[data-qa="grid-page-prev"]').attributes('aria-label')).toBe('Previous page')
    expect(wrapper.get('[data-qa="grid-page-next"]').attributes('aria-label')).toBe('Next page')
    expect(wrapper.findAll('.grid-pagination-page-number').map(button => button.attributes('data-qa'))).toEqual([
      'grid-page-1', 'grid-page-2', 'grid-page-3', 'grid-page-4',
    ])
    expect(wrapper.get('[data-qa="grid-page-2"]').attributes('aria-current')).toBe('page')
    expect(wrapper.get('[data-qa="grid-pagination-summary"]').text()).toBe('Showing 11-20 of 40 items')
    expect(wrapper.get('[data-qa="grid-pagination-summary"] [data-qa="grid-items-total"]').text()).toBe('40')
  })

  it('navigates through the hooks', async () => {
    const wrapper = pager(2)

    await wrapper.get('[data-qa="grid-page-4"]').trigger('click')
    await wrapper.get('[data-qa="grid-page-prev"]').trigger('click')
    await wrapper.get('[data-qa="grid-page-next"]').trigger('click')

    expect(wrapper.emitted('pageChange')).toEqual([[4], [1], [3]])
  })

  it('keeps the edge buttons natively disabled, without aria-disabled', () => {
    const first = pager(1)
    const prev = first.get('[data-qa="grid-page-prev"]')

    expect(prev.attributes('disabled')).toBeDefined()
    expect(prev.attributes('aria-disabled')).toBeUndefined()
    expect(first.get('[data-qa="grid-page-next"]').attributes('disabled')).toBeUndefined()
    expect(pager(4).get('[data-qa="grid-page-next"]').attributes('disabled')).toBeDefined()
  })
})

describe('column test hooks', () => {
  function table(extra: Record<string, unknown> = {}): ReturnType<typeof mount> {
    return mount(GridTable, {
      props: { columns, items: people, stateProvider: new InMemoryStateProvider(), ...extra },
    }) as ReturnType<typeof mount>
  }

  it('puts data-column-key on header, filter, body and footer cells: the key, else the sort field', () => {
    const wrapper = table()

    for (const selector of ['th.grid-header-cell', 'td.grid-search-cell', 'tr.grid-row:first-child td.grid-cell', 'td.grid-footer-cell']) {
      expect(wrapper.findAll(selector).map(cell => cell.attributes('data-column-key')), selector).toEqual(['name', 'age_years', undefined])
    }
  })

  it('finds a cell by row and column without counting columns', () => {
    const wrapper = table()

    expect(wrapper.get('tr.grid-row[data-row-key="20"] [data-column-key="age_years"]').text()).toBe('40')
  })

  it('lets column options override data-column-key', () => {
    const wrapper = table({
      columns: [{ key: 'name', label: 'Name', options: () => ({ 'data-column-key': 'custom' }) }] satisfies Column<Person>[],
    })

    expect(wrapper.get('td.grid-cell').attributes('data-column-key')).toBe('custom')
    expect(wrapper.get('th.grid-header-cell').attributes('data-column-key')).toBe('name')
  })

  it('marks the sort control with data-qa="sort-<field>"', async () => {
    const sorted: Array<[string, string | null]> = []
    const wrapper = table({ onSort: (field: string, order: string | null) => { sorted.push([field, order]) } })

    expect(wrapper.findAll('button.grid-sort-link').map(button => button.attributes('data-qa'))).toEqual(['sort-name', 'sort-age_years'])
    await wrapper.get('[data-qa="sort-age_years"]').trigger('click')

    expect(sorted).toEqual([['age_years', 'asc']])
  })

  it('GridSearch on its own carries data-column-key too', () => {
    const wrapper = mount(GridSearch, { props: { columns, stateProvider: new InMemoryStateProvider() } })

    expect(wrapper.findAll('td.grid-search-cell').map(cell => cell.attributes('data-column-key'))).toEqual(['name', 'age_years', undefined])
  })
})

describe('rowDataQa', () => {
  const rowColumns: Column<Person>[] = [{ key: 'name', label: 'Name', expandToggle: true }]

  function rowHooks(wrapper: ReturnType<typeof mount>): Array<string | undefined> {
    return wrapper.findAll('tr.grid-row').map(row => row.attributes('data-qa'))
  }

  it('numbers the rows by default', () => {
    const wrapper = mount(GridTable, { props: { columns: rowColumns, items: people } })

    expect(rowHooks(wrapper as ReturnType<typeof mount>)).toEqual(['row-0', 'row-1'])
  })

  it('numbers the rows with rowDataQa="index"', () => {
    const wrapper = mount(GridTable, { props: { columns: rowColumns, items: people, rowDataQa: 'index' } })

    expect(rowHooks(wrapper as ReturnType<typeof mount>)).toEqual(['row-0', 'row-1'])
  })

  it('names the rows by their key with rowDataQa="key"', () => {
    const wrapper = mount(GridTable, { props: { columns: rowColumns, items: people, rowDataQa: 'key' } })

    expect(rowHooks(wrapper as ReturnType<typeof mount>)).toEqual(['row-10', 'row-20'])
  })

  it('uses the Grid rowKey resolver and names nested rows by their own key', async () => {
    const rowState = new InMemoryRowStateProvider()
    rowState.set('u-10', 'expanded', true)
    const tree: Person[] = [{ ...people[0], children: [{ id: 11, uuid: 'u-11', name: 'Carol', age: 5 }] }, people[1]]
    const wrapper = mount(Grid<Person>, {
      props: {
        dataProvider: new ArrayDataProvider<Person>({ items: tree }),
        columns: rowColumns,
        rowKey: (person: Person) => person.uuid,
        rowStateProvider: rowState,
        rowDataQa: 'key',
      },
    })
    await flushPromises()

    expect(rowHooks(wrapper as ReturnType<typeof mount>)).toEqual(['row-u-10', 'row-u-11', 'row-u-20'])
  })

  it('names a row without a key by its position, apart from the keyed rows', () => {
    const keyless = [{ name: 'No id' }, { id: 7, name: 'With id' }] as unknown as Person[]
    const wrapper = mount(GridTable, { props: { columns: rowColumns, items: keyless, rowDataQa: 'key' } })

    expect(rowHooks(wrapper as ReturnType<typeof mount>)).toEqual(['row-index-0', 'row-7'])
  })

  it('gives a keyless row no name that a key of another row can have', () => {
    const mixed = [{ id: 3, name: 'Three' }, { name: 'A' }, { name: 'B' }, { name: 'C' }] as unknown as Person[]
    const wrapper = mount(GridTable, { props: { columns: rowColumns, items: mixed, rowDataQa: 'key' } })
    const hooks = rowHooks(wrapper as ReturnType<typeof mount>)

    expect(hooks).toEqual(['row-3', 'row-index-1', 'row-index-2', 'row-index-3'])
    expect(new Set(hooks).size).toBe(hooks.length)
  })

  it('lets rowOptions override data-qa in both modes', () => {
    const rowOptions = (person: Person): Record<string, string> => ({ 'data-qa': `person-${person.name}` })

    for (const rowDataQa of ['index', 'key'] as const) {
      const wrapper = mount(GridTable, { props: { columns: rowColumns, items: people, rowDataQa, rowOptions } })
      expect(rowHooks(wrapper as ReturnType<typeof mount>)).toEqual(['person-Alice', 'person-Bob'])
    }
  })

  it('Grid numbers the rows by default', async () => {
    const wrapper = mount(Grid<Person>, {
      props: { dataProvider: new ArrayDataProvider<Person>({ items: people }), columns: rowColumns },
    })
    await flushPromises()

    expect(rowHooks(wrapper as ReturnType<typeof mount>)).toEqual(['row-0', 'row-1'])
  })
})
