import { describe, it, expect } from 'vitest'
import { effectScope } from 'vue'
import { useRowSelection, ArrayDataProvider, InMemoryRowStateProvider } from '../../src/index'

interface Row {
  id: number
  code: string
  name: string
}

const rows: Row[] = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, code: `c-${i + 1}`, name: `Row ${i + 1}` }))

function pagedProvider(): ArrayDataProvider<Row> {
  const provider = new ArrayDataProvider<Row>({ items: rows })
  provider.setOffsetPagination({ page: 1, pageSize: 3 })
  return provider
}

async function goToPage(provider: ArrayDataProvider<Row>, page: number): Promise<void> {
  provider.setOffsetPagination({ page, pageSize: 3 })
  await provider.refresh()
}

describe('useRowSelection', () => {
  it('starts with nothing selected', () => {
    const selection = useRowSelection({ dataProvider: pagedProvider() })

    expect(selection.selectedKeys.value).toEqual([])
    expect(selection.allOnPageSelected.value).toBe(false)
    expect(selection.someOnPageSelected.value).toBe(false)
  })

  it('toggles one row and reports it', () => {
    const selection = useRowSelection({ dataProvider: pagedProvider() })

    selection.toggle(rows[1])

    expect(selection.isSelected(rows[1])).toBe(true)
    expect(selection.isSelected(rows[0])).toBe(false)
    expect(selection.selectedKeys.value).toEqual([2])
    expect(selection.someOnPageSelected.value).toBe(true)
    expect(selection.allOnPageSelected.value).toBe(false)

    selection.toggle(rows[1])

    expect(selection.selectedKeys.value).toEqual([])
  })

  it('sets one row explicitly, whatever its state was', () => {
    const selection = useRowSelection({ dataProvider: pagedProvider() })

    selection.toggle(rows[0], true)
    selection.toggle(rows[0], true)
    expect(selection.selectedKeys.value).toEqual([1])

    selection.toggle(rows[0], false)
    selection.toggle(rows[0], false)
    expect(selection.selectedKeys.value).toEqual([])
  })

  it('togglePage selects every row of the current page, then clears the page', () => {
    const selection = useRowSelection({ dataProvider: pagedProvider() })

    selection.togglePage()

    expect(selection.selectedKeys.value).toEqual([1, 2, 3])
    expect(selection.allOnPageSelected.value).toBe(true)
    expect(selection.someOnPageSelected.value).toBe(false)

    selection.togglePage()

    expect(selection.selectedKeys.value).toEqual([])
  })

  it('togglePage completes a partly selected page', () => {
    const selection = useRowSelection({ dataProvider: pagedProvider() })
    selection.toggle(rows[2])

    selection.togglePage()

    expect(selection.selectedKeys.value).toEqual([1, 2, 3])
  })

  it('togglePage(true) and togglePage(false) set the page explicitly', () => {
    const selection = useRowSelection({ dataProvider: pagedProvider() })

    selection.togglePage(false)
    expect(selection.selectedKeys.value).toEqual([])

    selection.togglePage(true)
    selection.togglePage(true)
    expect(selection.selectedKeys.value).toEqual([1, 2, 3])
  })

  it('keeps the selection of other pages and follows the page of the provider', async () => {
    const provider = pagedProvider()
    const selection = useRowSelection({ dataProvider: provider })
    selection.togglePage()

    await goToPage(provider, 2)

    expect(selection.allOnPageSelected.value).toBe(false)
    expect(selection.someOnPageSelected.value).toBe(false)
    selection.toggle(rows[4])
    expect(selection.selectedKeys.value).toEqual([1, 2, 3, 5])

    selection.togglePage(false)
    expect(selection.selectedKeys.value).toEqual([1, 2, 3])

    await goToPage(provider, 1)
    expect(selection.allOnPageSelected.value).toBe(true)
  })

  it('clear removes the whole selection, on every page', async () => {
    const provider = pagedProvider()
    const selection = useRowSelection({ dataProvider: provider })
    selection.togglePage()
    await goToPage(provider, 2)
    selection.togglePage()

    selection.clear()

    expect(selection.selectedKeys.value).toEqual([])
  })

  it('an empty page is not "all selected"', () => {
    const selection = useRowSelection({ dataProvider: new ArrayDataProvider<Row>({ items: [] }) })

    selection.togglePage()

    expect(selection.allOnPageSelected.value).toBe(false)
    expect(selection.selectedKeys.value).toEqual([])
  })

  it('uses a custom row key and keeps the key type', () => {
    const selection = useRowSelection({ dataProvider: pagedProvider(), rowKey: row => row.code })

    selection.toggle(rows[0])

    expect(selection.selectedKeys.value).toEqual(['c-1'])
  })

  it('ignores a row without a key', () => {
    const provider = new ArrayDataProvider<{ name: string }>({ items: [{ name: 'no key' }] })
    const selection = useRowSelection({ dataProvider: provider })

    selection.toggle({ name: 'no key' })
    selection.togglePage()

    expect(selection.selectedKeys.value).toEqual([])
    expect(selection.isSelected({ name: 'no key' })).toBe(false)
    expect(selection.allOnPageSelected.value).toBe(false)
  })

  it('stores the selection as the "selected" flag of the row state provider it returns', () => {
    const rowStateProvider = new InMemoryRowStateProvider()
    rowStateProvider.set(3, 'selected', true)
    rowStateProvider.set(1, 'expanded', true)
    const selection = useRowSelection({ dataProvider: pagedProvider(), rowStateProvider })

    expect(selection.rowStateProvider).toBe(rowStateProvider)
    expect(selection.selectedKeys.value).toEqual([3])

    selection.toggle(rows[0])
    expect(rowStateProvider.get(1, 'selected')).toBe(true)

    selection.clear()
    expect(rowStateProvider.entries('selected')).toEqual([])
    expect(rowStateProvider.get(1, 'expanded')).toBe(true)
  })

  it('creates its own row state provider when none is given', () => {
    const selection = useRowSelection({ dataProvider: pagedProvider() })

    selection.toggle(rows[0])

    expect(selection.rowStateProvider).toBeInstanceOf(InMemoryRowStateProvider)
    expect(selection.rowStateProvider.entries('selected')).toEqual([1])
  })

  it('can keep a second selection under another flag', () => {
    const rowStateProvider = new InMemoryRowStateProvider()
    const selected = useRowSelection({ dataProvider: pagedProvider(), rowStateProvider })
    const starred = useRowSelection({ dataProvider: pagedProvider(), rowStateProvider, flag: 'starred' })

    selected.toggle(rows[0])
    starred.toggle(rows[1])

    expect(selected.selectedKeys.value).toEqual([1])
    expect(starred.selectedKeys.value).toEqual([2])
  })

  it('works outside a component and its computed values are reactive', () => {
    const scope = effectScope()
    scope.run(() => {
      const selection = useRowSelection({ dataProvider: pagedProvider() })
      const seen: number[] = []
      seen.push(selection.selectedKeys.value.length)
      selection.togglePage()
      seen.push(selection.selectedKeys.value.length)
      expect(seen).toEqual([0, 3])
    })
    scope.stop()
  })
})
