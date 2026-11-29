import { describe, it, expect } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { Grid, CallbackDataProvider, ArrayDataProvider, InMemoryStateProvider } from '../src/index'
import type { Column, KeysetPaginationState, LoadResult } from '../src/index'

interface TestItem {
  id: number
  name: string
}

const allItems: TestItem[] = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, name: `Item ${i + 1}` }))
const columns: Column<TestItem>[] = [{ key: 'id', label: 'ID' }, { key: 'name', label: 'Name', sort: 'name' }]
const pageSize = 5

function keysetProvider(stateProvider = new InMemoryStateProvider()): {
  provider: CallbackDataProvider<TestItem>
  stateProvider: InMemoryStateProvider
  requestedCursors: Array<unknown[] | null>
  notified: KeysetPaginationState[]
} {
  const requestedCursors: Array<unknown[] | null> = []
  const notified: KeysetPaginationState[] = []
  let loaded: TestItem[] = []
  const provider: CallbackDataProvider<TestItem> = new CallbackDataProvider<TestItem>({
    stateProvider,
    loadFn: (_options, keyset): Promise<LoadResult<TestItem>> => {
      const lastId = (keyset?.cursor?.[0] as number | undefined) ?? null
      requestedCursors.push(keyset?.cursor ?? null)
      const page = allItems.filter(item => lastId === null || item.id > lastId).slice(0, pageSize)
      loaded = lastId === null ? page : [...loaded, ...page]
      provider.setKeysetPagination({ cursor: [page[page.length - 1].id], pageSize, hasNextPage: true })
      return Promise.resolve({ items: loaded })
    },
    keysetPaginationFn: state => { notified.push({ ...state }) },
  })
  provider.setKeysetPagination({ cursor: null, pageSize, hasNextPage: false })
  return { provider, stateProvider, requestedCursors, notified }
}

async function mountWithTwoPages(setup: ReturnType<typeof keysetProvider>): Promise<ReturnType<typeof mount>> {
  const wrapper = mount(Grid<TestItem>, { props: { dataProvider: setup.provider, columns } })
  await flushPromises()
  await setup.provider.load()
  await flushPromises()
  expect(setup.requestedCursors).toEqual([null, [5]])
  expect(wrapper.findAll('tr.grid-row')).toHaveLength(10)
  return wrapper as ReturnType<typeof mount>
}

describe('Grid resets the keyset cursor', () => {
  it('on a sort click, so the list starts again from its first page', async () => {
    const setup = keysetProvider()
    const wrapper = await mountWithTwoPages(setup)

    await wrapper.get('button.grid-sort-link').trigger('click')
    await flushPromises()

    expect(setup.requestedCursors).toEqual([null, [5], null])
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(5)
  })

  it('on a filter change in the state provider', async () => {
    const setup = keysetProvider()
    const wrapper = await mountWithTwoPages(setup)

    setup.stateProvider.setFilter('name', 'Item')
    await flushPromises()

    expect(setup.requestedCursors).toEqual([null, [5], null])
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(5)
  })

  it('on a sort change in the state provider', async () => {
    const setup = keysetProvider()
    await mountWithTwoPages(setup)

    setup.stateProvider.setSort('name', 'desc')
    await flushPromises()

    expect(setup.requestedCursors).toEqual([null, [5], null])
  })

  it('keeps the page size and tells keysetPaginationFn about the reset', async () => {
    const setup = keysetProvider()
    const wrapper = await mountWithTwoPages(setup)
    setup.notified.length = 0

    await wrapper.get('button.grid-sort-link').trigger('click')

    expect(setup.notified[0]).toEqual({ cursor: null, pageSize, hasNextPage: true })
  })

  it('does not touch the cursor on a plain reload or a page change in the state', async () => {
    const setup = keysetProvider()
    await mountWithTwoPages(setup)

    setup.stateProvider.setValue('page', '2')
    await flushPromises()

    expect(setup.provider.getKeysetPagination()?.cursor).toEqual([10])
    expect(setup.requestedCursors).toEqual([null, [5]])
  })

  it('resets the cursor of an ArrayDataProvider too', async () => {
    const stateProvider = new InMemoryStateProvider()
    const provider = new ArrayDataProvider<TestItem>({ items: allItems, stateProvider })
    provider.setKeysetPagination({ cursor: [10], pageSize, hasNextPage: true })
    mount(Grid<TestItem>, { props: { dataProvider: provider, columns } })
    await flushPromises()
    expect(provider.getKeysetPagination()?.cursor).toEqual([10])

    stateProvider.setFilter('name', 'Item 1')
    await flushPromises()

    expect(provider.getKeysetPagination()).toEqual({ cursor: null, pageSize, hasNextPage: true })
  })

  it('leaves a provider without keyset pagination alone', async () => {
    const stateProvider = new InMemoryStateProvider()
    const provider = new CallbackDataProvider<TestItem>({ stateProvider, loadFn: () => Promise.resolve({ items: allItems }) })
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns } })
    await flushPromises()

    stateProvider.setFilter('name', 'Item')
    await flushPromises()

    expect(wrapper.findAll('tr.grid-row')).toHaveLength(20)
    expect(wrapper.emitted('error')).toBeUndefined()
  })
})
