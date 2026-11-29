import { describe, it, expect } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import { Grid, PagePagination, ArrayDataProvider, selectionColumn, useRowSelection } from '../src/index'
import type { Column, PaginationInfo, RowContext, UseRowSelectionReturn } from '../src/index'

interface Row {
  id: number
  name: string
}

const rows: Row[] = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` }))

function mountSelectableGrid(options: Parameters<typeof selectionColumn<Row>>[1] = {}, extraColumns: Column<Row>[] = []): {
  wrapper: ReturnType<typeof mount>
  selection: UseRowSelectionReturn<Row>
  provider: ArrayDataProvider<Row>
} {
  const provider = new ArrayDataProvider<Row>({ items: rows })
  provider.setOffsetPagination({ page: 1, pageSize: 3 })
  const selection = useRowSelection({ dataProvider: provider })
  const columns: Column<Row>[] = [selectionColumn(selection, options), { key: 'name', label: 'Name' }, ...extraColumns]
  const wrapper = mount(Grid<Row>, {
    props: { dataProvider: provider, columns, rowStateProvider: selection.rowStateProvider },
    slots: {
      pagination: (scope: { pagination: PaginationInfo; setPage: (page: number) => Promise<void> }) => h(PagePagination, {
        currentPage: scope.pagination.currentPage,
        totalPages: scope.pagination.totalPages,
        totalItems: scope.pagination.totalItems,
        itemsPerPage: scope.pagination.pageSize,
        onPageChange: scope.setPage,
      }),
    },
  }) as ReturnType<typeof mount>
  return { wrapper, selection, provider }
}

function rowBoxes(wrapper: ReturnType<typeof mount>): HTMLInputElement[] {
  return wrapper.findAll('[data-qa="grid-select-row"]').map(box => box.element as HTMLInputElement)
}

function headerBox(wrapper: ReturnType<typeof mount>): HTMLInputElement {
  return wrapper.get('[data-qa="grid-select-all"]').element as HTMLInputElement
}

describe('selectionColumn', () => {
  it('renders a named checkbox per row and a named header checkbox', async () => {
    const { wrapper } = mountSelectableGrid()
    await flushPromises()

    expect(rowBoxes(wrapper).map(box => [box.type, box.getAttribute('aria-label'), box.checked])).toEqual([
      ['checkbox', 'Select row 1', false],
      ['checkbox', 'Select row 2', false],
      ['checkbox', 'Select row 3', false],
    ])
    const header = headerBox(wrapper)
    expect(header.type).toBe('checkbox')
    expect(header.getAttribute('aria-label')).toBe('Select all rows on this page')
    expect(header.checked).toBe(false)
    expect(header.indeterminate).toBe(false)
    expect(wrapper.get('th.grid-header-cell').attributes('data-column-key')).toBe('select')
  })

  it('selects a row from its checkbox and shows the header as partly selected', async () => {
    const { wrapper, selection } = mountSelectableGrid()
    await flushPromises()

    await wrapper.findAll('[data-qa="grid-select-row"]')[1].setValue(true)

    expect(selection.selectedKeys.value).toEqual([2])
    expect(rowBoxes(wrapper).map(box => box.checked)).toEqual([false, true, false])
    expect(headerBox(wrapper).indeterminate).toBe(true)
    expect(headerBox(wrapper).checked).toBe(false)

    await wrapper.findAll('[data-qa="grid-select-row"]')[1].setValue(false)

    expect(selection.selectedKeys.value).toEqual([])
    expect(headerBox(wrapper).indeterminate).toBe(false)
  })

  it('selects and clears the page from the header checkbox', async () => {
    const { wrapper, selection } = mountSelectableGrid()
    await flushPromises()

    await wrapper.get('[data-qa="grid-select-all"]').setValue(true)

    expect(selection.selectedKeys.value).toEqual([1, 2, 3])
    expect(rowBoxes(wrapper).every(box => box.checked)).toBe(true)
    expect(headerBox(wrapper).checked).toBe(true)
    expect(headerBox(wrapper).indeterminate).toBe(false)

    await wrapper.get('[data-qa="grid-select-all"]').setValue(false)

    expect(selection.selectedKeys.value).toEqual([])
    expect(rowBoxes(wrapper).some(box => box.checked)).toBe(false)
  })

  it('keeps the selection across pages and shows the header state of the page on screen', async () => {
    const { wrapper, selection } = mountSelectableGrid()
    await flushPromises()
    await wrapper.get('[data-qa="grid-select-all"]').setValue(true)

    await wrapper.get('[data-qa="grid-page-2"]').trigger('click')
    await flushPromises()

    expect(rowBoxes(wrapper).map(box => box.checked)).toEqual([false, false])
    expect(headerBox(wrapper).checked).toBe(false)
    expect(selection.selectedKeys.value).toEqual([1, 2, 3])

    await wrapper.get('[data-qa="grid-page-1"]').trigger('click')
    await flushPromises()

    expect(rowBoxes(wrapper).every(box => box.checked)).toBe(true)
    expect(headerBox(wrapper).checked).toBe(true)
  })

  it('follows changes made through the composable', async () => {
    const { wrapper, selection } = mountSelectableGrid()
    await flushPromises()

    selection.togglePage()
    await flushPromises()
    expect(rowBoxes(wrapper).every(box => box.checked)).toBe(true)

    selection.clear()
    await flushPromises()
    expect(rowBoxes(wrapper).some(box => box.checked)).toBe(false)
    expect(headerBox(wrapper).checked).toBe(false)
  })

  it('does not trigger onRowClick when a checkbox is clicked', async () => {
    const provider = new ArrayDataProvider<Row>({ items: rows })
    const selection = useRowSelection({ dataProvider: provider })
    const clicked: number[] = []
    const wrapper = mount(Grid<Row>, {
      props: {
        dataProvider: provider,
        columns: [selectionColumn(selection), { key: 'name', label: 'Name' }],
        onRowClick: (row: Row) => { clicked.push(row.id) },
      },
    })
    await flushPromises()

    await wrapper.get('[data-qa="grid-select-row"]').trigger('click')

    expect(clicked).toEqual([])
  })

  it('takes the labels and the column key from the options', async () => {
    const { wrapper } = mountSelectableGrid({
      key: 'bulk',
      headerLabel: 'Select every user on this page',
      rowLabel: row => `Select ${row.name}`,
    })
    await flushPromises()

    expect(headerBox(wrapper).getAttribute('aria-label')).toBe('Select every user on this page')
    expect(rowBoxes(wrapper)[0].getAttribute('aria-label')).toBe('Select Row 1')
    expect(wrapper.get('td.grid-cell').attributes('data-column-key')).toBe('bulk')
  })

  it('shares the selected flag with other cells through the row context', async () => {
    const flags: Column<Row> = {
      key: 'flag',
      label: 'Flag',
      component: (_row, _index, context?: RowContext) => ({ is: 'span', props: { class: 'flag' }, content: context?.rowState.get('selected') ? 'yes' : 'no' }),
    }
    const { wrapper } = mountSelectableGrid({}, [flags])
    await flushPromises()

    await wrapper.findAll('[data-qa="grid-select-row"]')[0].setValue(true)

    expect(wrapper.findAll('.flag').map(flag => flag.text())).toEqual(['yes', 'no', 'no'])
  })
})
