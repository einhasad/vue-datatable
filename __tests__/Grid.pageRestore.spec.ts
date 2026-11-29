import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import {
  Grid,
  CallbackDataProvider,
  ArrayDataProvider,
  InMemoryStateProvider,
  LocalStorageStateProvider,
  QueryParamsStateProvider,
} from '../src/index'
import type { Column, LoadResult, OffsetPaginationState, PaginationInfo, StateProvider } from '../src/index'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

async function routerAt(url: string): Promise<Router> {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] })
  await router.push(url)
  await router.isReady()
  return router
}

interface TestItem {
  id: number
  name: string
}

const allItems: TestItem[] = Array.from({ length: 23 }, (_, i) => ({ id: i + 1, name: `Item ${i + 1}` }))
const columns: Column<TestItem>[] = [{ key: 'id', label: 'ID' }, { key: 'name', label: 'Name', sort: 'name' }]

function serverProvider(stateProvider: StateProvider): {
  provider: CallbackDataProvider<TestItem>
  requestedPages: number[]
} {
  const requestedPages: number[] = []
  const provider = new CallbackDataProvider<TestItem>({
    stateProvider,
    loadFn: (_options, _keyset, offset): Promise<LoadResult<TestItem>> => {
      const page = offset?.page ?? 1
      const pageSize = offset?.pageSize ?? 5
      requestedPages.push(page)
      return Promise.resolve({
        items: allItems.slice((page - 1) * pageSize, page * pageSize),
        pagination: { currentPage: page, pageSize, totalItems: allItems.length },
      })
    },
    offsetPaginationFn: () => {},
  })
  provider.setOffsetPagination({ page: 1, pageSize: 5 })
  return { provider, requestedPages }
}

const paginationSlot = {
  pagination: (scope: { pagination: PaginationInfo; setPage: (page: number) => Promise<void> }) => h('div', [
    h('span', { class: 'current-page' }, String(scope.pagination.currentPage)),
    h('button', { type: 'button', class: 'go-2', onClick: () => { void scope.setPage(2) } }, '2'),
  ]),
}

function firstIds(wrapper: ReturnType<typeof mount>): string[] {
  return wrapper.findAll('tbody tr.grid-row').map(row => row.find('td').text())
}

describe('Grid restores the page from the state provider', () => {
  it('loads the stored page with the first load, once', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', '3')
    const { provider, requestedPages } = serverProvider(stateProvider)

    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(requestedPages).toEqual([3])
    expect(firstIds(wrapper)).toEqual(['11', '12', '13', '14', '15'])
    expect(wrapper.find('.current-page').text()).toBe('3')
    expect(stateProvider.getValue('page')).toBe('3')
  })

  it('restores the page an earlier Grid stored in localStorage', async () => {
    const storageKey = 'page-restore-spec'
    localStorage.removeItem(storageKey)
    const first = serverProvider(new LocalStorageStateProvider({ storageKey }))
    const firstGrid = mount(Grid<TestItem>, { props: { dataProvider: first.provider, columns }, slots: paginationSlot })
    await flushPromises()
    await firstGrid.find('.go-2').trigger('click')
    await flushPromises()
    firstGrid.unmount()

    const second = serverProvider(new LocalStorageStateProvider({ storageKey }))
    const secondGrid = mount(Grid<TestItem>, { props: { dataProvider: second.provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(second.requestedPages).toEqual([2])
    expect(firstIds(secondGrid)).toEqual(['6', '7', '8', '9', '10'])
    localStorage.removeItem(storageKey)
  })

  it('restores the page of an ArrayDataProvider and clamps a page past the end', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', '2')
    const provider = new ArrayDataProvider<TestItem>({ items: allItems, stateProvider })
    provider.setOffsetPagination({ page: 1, pageSize: 5 })
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()
    expect(firstIds(wrapper)).toEqual(['6', '7', '8', '9', '10'])

    const pastEnd = new InMemoryStateProvider()
    pastEnd.setValue('page', '99')
    const clamped = new ArrayDataProvider<TestItem>({ items: allItems, stateProvider: pastEnd })
    clamped.setOffsetPagination({ page: 1, pageSize: 5 })
    const clampedGrid = mount(Grid<TestItem>, { props: { dataProvider: clamped, columns }, slots: paginationSlot })
    await flushPromises()

    expect(firstIds(clampedGrid)).toEqual(['21', '22', '23'])
    expect(clampedGrid.find('.current-page').text()).toBe('5')
  })

  it.each([
    ['abc'],
    ['0'],
    ['-2'],
    ['1.5'],
    [''],
  ])('ignores a stored page that is not a positive whole number (%s)', async (stored) => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.state.filters.page = stored
    const { provider, requestedPages } = serverProvider(stateProvider)

    mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(requestedPages).toEqual([1])
  })

  it('uses the first value when the stored page holds several', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', ['4', '2'])
    const { provider, requestedPages } = serverProvider(stateProvider)

    mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(requestedPages).toEqual([4])
  })

  it('leaves a provider without offset pagination alone', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', '3')
    const loadFn = vi.fn().mockResolvedValue({ items: allItems.slice(0, 2) })
    const provider = new CallbackDataProvider<TestItem>({ stateProvider, loadFn })

    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns } })
    await flushPromises()

    expect(loadFn).toHaveBeenCalledTimes(1)
    expect(firstIds(wrapper)).toEqual(['1', '2'])
  })

  it('keeps the page size and totals of the provider when it applies the stored page', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', '2')
    const seen: OffsetPaginationState[] = []
    const provider = new CallbackDataProvider<TestItem>({
      stateProvider,
      loadFn: (_options, _keyset, offset) => {
        if (offset) seen.push({ ...offset })
        return Promise.resolve({ items: [] })
      },
      offsetPaginationFn: () => {},
    })
    provider.setOffsetPagination({ page: 1, pageSize: 7, totalItems: 40 })

    mount(Grid<TestItem>, { props: { dataProvider: provider, columns } })
    await flushPromises()

    expect(seen).toEqual([{ page: 2, pageSize: 7, totalItems: 40 }])
  })
})

describe('Grid follows a page change that comes from the state provider', () => {
  it('loads the new page once', async () => {
    const stateProvider = new InMemoryStateProvider()
    const { provider, requestedPages } = serverProvider(stateProvider)
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    stateProvider.setValue('page', '4')
    await flushPromises()

    expect(requestedPages).toEqual([1, 4])
    expect(firstIds(wrapper)).toEqual(['16', '17', '18', '19', '20'])
  })

  it('goes back to page 1 when the page is removed from the state', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', '3')
    const { provider, requestedPages } = serverProvider(stateProvider)
    mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    stateProvider.deleteValue('page')
    await flushPromises()

    expect(requestedPages).toEqual([3, 1])
  })

  it('does not load twice when the Grid changes the page itself', async () => {
    const stateProvider = new InMemoryStateProvider()
    const { provider, requestedPages } = serverProvider(stateProvider)
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    await wrapper.find('.go-2').trigger('click')
    await flushPromises()

    expect(requestedPages).toEqual([1, 2])
    expect(stateProvider.getValue('page')).toBe('2')
  })

  it('a filter change still resets to page 1 with one load', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', '3')
    const { provider, requestedPages } = serverProvider(stateProvider)
    mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    stateProvider.setFilter('name', 'Item')
    await flushPromises()

    expect(requestedPages).toEqual([3, 1])
    expect(stateProvider.getValue('page')).toBe('1')
  })

  it('a sort click still resets to page 1 with one load', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', '3')
    const { provider, requestedPages } = serverProvider(stateProvider)
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    await wrapper.get('button.grid-sort-link').trigger('click')
    await flushPromises()

    expect(requestedPages).toEqual([3, 1])
  })

  it('takes the page of the state when filter and page change together', async () => {
    const stateProvider = new InMemoryStateProvider()
    const { provider, requestedPages } = serverProvider(stateProvider)
    mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    stateProvider.setFilter('name', 'Item')
    stateProvider.setValue('page', '2')
    await flushPromises()

    expect(requestedPages).toEqual([1, 2])
    expect(stateProvider.getValue('page')).toBe('2')
  })
})

describe('Grid page in the URL (QueryParamsStateProvider)', () => {
  it('opens the page of the URL and follows back and forward navigation', async () => {
    const router = await routerAt('/?users-page=3')
    const stateProvider = new QueryParamsStateProvider({ router, prefix: 'users' })
    const { provider, requestedPages } = serverProvider(stateProvider)
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()
    expect(requestedPages).toEqual([3])
    expect(firstIds(wrapper)[0]).toBe('11')

    await router.push('/?users-page=4')
    await flushPromises()
    expect(requestedPages).toEqual([3, 4])

    router.back()
    await new Promise(resolve => setTimeout(resolve, 0))
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/?users-page=3')
    expect(requestedPages).toEqual([3, 4, 3])
    expect(firstIds(wrapper)[0]).toBe('11')
  })

  it('writes the page the Grid selects to the URL and loads it once', async () => {
    const router = await routerAt('/')
    const stateProvider = new QueryParamsStateProvider({ router, prefix: 'users' })
    const { provider, requestedPages } = serverProvider(stateProvider)
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    await wrapper.find('.go-2').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.fullPath).toBe('/?users-page=2')
    expect(requestedPages).toEqual([1, 2])
  })
})
