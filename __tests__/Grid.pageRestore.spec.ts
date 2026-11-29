import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import {
  Grid,
  CallbackDataProvider,
  ArrayDataProvider,
  ElasticSearchDataProvider,
  InMemoryStateProvider,
  LocalStorageStateProvider,
  PagePagination,
  QueryParamsStateProvider,
} from '../src/index'
import type { Column, LoadResult, OffsetPaginationState, PaginationInfo, StateProvider } from '../src/index'
import { waitForGridLoaded } from '../src/testing'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { withoutGetError } from './helpers'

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

describe('Grid opens the last page when the page is past the end', () => {
  function shrinkingProvider(stateProvider: StateProvider, totals: number[]): {
    provider: CallbackDataProvider<TestItem>
    requestedPages: number[]
  } {
    const requestedPages: number[] = []
    const provider = new CallbackDataProvider<TestItem>({
      stateProvider,
      loadFn: (_options, _keyset, offset): Promise<LoadResult<TestItem>> => {
        const page = offset?.page ?? 1
        const total = totals[Math.min(requestedPages.length, totals.length - 1)]
        requestedPages.push(page)
        return Promise.resolve({
          items: allItems.slice(0, total).slice((page - 1) * 5, page * 5),
          pagination: { currentPage: page, pageSize: 5, totalItems: total },
        })
      },
      offsetPaginationFn: () => {},
    })
    provider.setOffsetPagination({ page: 1, pageSize: 5 })
    return { provider, requestedPages }
  }

  function storedPage(page: string): InMemoryStateProvider {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', page)
    return stateProvider
  }

  it('loads the last page after a stored page that no longer exists, and stores it', async () => {
    const stateProvider = storedPage('9')
    const { provider, requestedPages } = serverProvider(stateProvider)

    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(requestedPages).toEqual([9, 5])
    expect(firstIds(wrapper)).toEqual(['21', '22', '23'])
    expect(wrapper.find('.current-page').text()).toBe('5')
    expect(stateProvider.getValue('page')).toBe('5')
    expect(wrapper.find('.grid-empty-row').exists()).toBe(false)
    expect(wrapper.emitted('loaded')).toHaveLength(1)
  })

  it('marks the last page as current in PagePagination and shows its range', async () => {
    const { provider } = serverProvider(storedPage('9'))

    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: provider, columns },
      slots: {
        pagination: (scope: { pagination: PaginationInfo; setPage: (page: number) => Promise<void> }) => h(PagePagination, {
          currentPage: scope.pagination.currentPage,
          totalPages: scope.pagination.totalPages,
          totalItems: scope.pagination.totalItems,
          itemsPerPage: scope.pagination.pageSize,
          showSummary: true,
          onPageChange: scope.setPage,
        }),
      },
    })
    await flushPromises()

    expect(wrapper.get('[data-qa="grid-page-5"]').attributes('aria-current')).toBe('page')
    expect(wrapper.get('[data-qa="grid-pagination-summary"]').text()).toBe('Showing 21-23 of 23 items')
    expect(wrapper.find('.grid-empty-row').exists()).toBe(false)
  })

  function answeredByHand(): { provider: CallbackDataProvider<TestItem>; answers: Array<(result: LoadResult<TestItem>) => void> } {
    const answers: Array<(result: LoadResult<TestItem>) => void> = []
    const provider = new CallbackDataProvider<TestItem>({
      stateProvider: storedPage('9'),
      loadFn: () => new Promise<LoadResult<TestItem>>((resolve) => { answers.push(resolve) }),
      offsetPaginationFn: () => {},
    })
    provider.setOffsetPagination({ page: 1, pageSize: 5 })
    return { provider, answers }
  }

  const pageNine: LoadResult<TestItem> = { items: [], pagination: { currentPage: 9, pageSize: 5, totalItems: 23 } }
  const pageFive: LoadResult<TestItem> = { items: allItems.slice(20), pagination: { currentPage: 5, pageSize: 5, totalItems: 23 } }

  it('stays busy and not loaded from the first request until the last page has arrived', async () => {
    const { provider, answers } = answeredByHand()
    const rendered: string[] = []
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: provider, columns },
      slots: {
        table: (scope: { loading: boolean; loaded: boolean }) => {
          rendered.push(`loading=${scope.loading} loaded=${scope.loaded}`)
          return h('div')
        },
      },
    })
    await flushPromises()
    rendered.length = 0

    answers[0](pageNine)
    await flushPromises()

    expect(answers).toHaveLength(2)
    expect([...new Set(rendered)]).toEqual(['loading=true loaded=false'])
    expect(wrapper.attributes('aria-busy')).toBe('true')
    expect(wrapper.attributes('data-loaded')).toBeUndefined()

    answers[1](pageFive)
    await flushPromises()

    expect(rendered[rendered.length - 1]).toBe('loading=false loaded=true')
    expect(wrapper.attributes('aria-busy')).toBe('false')
    expect(wrapper.attributes('data-loaded')).toBe('true')
  })

  it('never renders the empty state for the page that does not exist', async () => {
    const { provider, answers } = answeredByHand()
    let emptyStateRenders = 0
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: provider, columns },
      slots: {
        empty: () => {
          emptyStateRenders++
          return h('p', 'Nothing here')
        },
      },
    })
    await flushPromises()

    answers[0](pageNine)
    await flushPromises()
    answers[1](pageFive)
    await flushPromises()

    expect(emptyStateRenders).toBe(0)
    expect(firstIds(wrapper)).toEqual(['21', '22', '23'])
  })

  it('waitForGridLoaded resolves when the last page is on screen', async () => {
    const { provider, answers } = answeredByHand()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, attachTo: document.body })
    let resolved = false
    const waiting = waitForGridLoaded(wrapper.element).then(() => { resolved = true })

    answers[0](pageNine)
    await flushPromises()
    expect(resolved).toBe(false)

    answers[1](pageFive)
    await waiting

    expect(firstIds(wrapper)).toEqual(['21', '22', '23'])
    wrapper.unmount()
  })

  it('rewrites the page in the URL', async () => {
    const router = await routerAt('/?users-page=9')
    const { provider, requestedPages } = serverProvider(new QueryParamsStateProvider({ router, prefix: 'users' }))

    mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(requestedPages).toEqual([9, 5])
    expect(router.currentRoute.value.fullPath).toBe('/?users-page=5')
  })

  it('does the same for a page that a state change asks for', async () => {
    const stateProvider = new InMemoryStateProvider()
    const { provider, requestedPages } = serverProvider(stateProvider)
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    stateProvider.setValue('page', '9')
    await flushPromises()

    expect(requestedPages).toEqual([1, 9, 5])
    expect(firstIds(wrapper)).toEqual(['21', '22', '23'])
    expect(stateProvider.getValue('page')).toBe('5')
    expect(wrapper.emitted('loaded')).toHaveLength(2)
  })

  it('does the same when the list got shorter before a page of the pager is opened', async () => {
    const stateProvider = new InMemoryStateProvider()
    const { provider, requestedPages } = shrinkingProvider(stateProvider, [23, 8])
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: provider, columns },
      slots: {
        pagination: (scope: { pagination: PaginationInfo; setPage: (page: number) => Promise<void> }) =>
          h('button', { type: 'button', class: 'go-last', onClick: () => { void scope.setPage(scope.pagination.totalPages) } }, 'Last'),
      },
    })
    await flushPromises()

    await wrapper.find('.go-last').trigger('click')
    await flushPromises()

    expect(requestedPages).toEqual([1, 5, 2])
    expect(firstIds(wrapper)).toEqual(['6', '7', '8'])
    expect(stateProvider.getValue('page')).toBe('2')
  })

  it('corrects the page once per load', async () => {
    const stateProvider = storedPage('9')
    const { provider, requestedPages } = shrinkingProvider(stateProvider, [23, 12])

    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(requestedPages).toEqual([9, 5])
    expect(stateProvider.getValue('page')).toBe('5')
    expect(wrapper.find('.grid-empty-row').exists()).toBe(true)
    expect(wrapper.attributes('aria-busy')).toBe('false')
    expect(wrapper.emitted('loaded')).toHaveLength(1)
  })

  it('leaves the page alone when the result has no rows at all', async () => {
    const stateProvider = storedPage('3')
    const { provider, requestedPages } = shrinkingProvider(stateProvider, [0])

    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(requestedPages).toEqual([3])
    expect(stateProvider.getValue('page')).toBe('3')
    expect(wrapper.find('.grid-empty-row').exists()).toBe(true)
  })

  it('leaves the page alone when the provider reports no totals', async () => {
    const stateProvider = storedPage('3')
    const loadFn = vi.fn().mockResolvedValue({ items: [] })
    const provider = new CallbackDataProvider<TestItem>({ stateProvider, loadFn, offsetPaginationFn: () => {} })
    provider.setOffsetPagination({ page: 1, pageSize: 5 })

    mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(loadFn).toHaveBeenCalledTimes(1)
    expect(stateProvider.getValue('page')).toBe('3')
  })

  it('reports a failed load of the last page like any failed load', async () => {
    const stateProvider = storedPage('9')
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: [], pagination: { currentPage: 9, pageSize: 5, totalItems: 23 } })
      .mockRejectedValueOnce(new Error('last page failed'))
    const provider = new CallbackDataProvider<TestItem>({ stateProvider, loadFn, offsetPaginationFn: () => {} })
    provider.setOffsetPagination({ page: 1, pageSize: 5 })

    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: provider, columns },
      slots: { error: ({ error }: { error: Error }) => h('p', { class: 'failure' }, error.message) },
    })
    await flushPromises()

    expect(wrapper.find('.failure').text()).toBe('last page failed')
    expect(wrapper.emitted('error')).toHaveLength(1)
    expect(wrapper.emitted('loaded')).toBeUndefined()
    expect(wrapper.attributes('data-loaded')).toBe('true')
  })

  describe('with a provider that has no getError()', () => {
    const errorSlot = { error: ({ error }: { error: Error }) => h('p', { class: 'failure' }, error.message) }

    function failingAfter(stateProvider: StateProvider, answers: Array<LoadResult<TestItem> | Error>) {
      const loadFn = vi.fn()
      for (const answer of answers) {
        if (answer instanceof Error) loadFn.mockRejectedValueOnce(answer)
        else loadFn.mockResolvedValueOnce(answer)
      }
      const provider = new CallbackDataProvider<TestItem>({ stateProvider, loadFn, offsetPaginationFn: () => {} })
      provider.setOffsetPagination({ page: 1, pageSize: 5 })
      return withoutGetError(provider)
    }

    it('keeps the failure of the last page load on screen', async () => {
      const dataProvider = failingAfter(storedPage('9'), [pageNine, new Error('last page failed')])

      const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
      await flushPromises()

      expect(wrapper.find('.failure').text()).toBe('last page failed')
      expect(wrapper.attributes('aria-busy')).toBe('false')
    })

    it('keeps the failure of a load whose page was past the end before it started', async () => {
      const stateProvider = new InMemoryStateProvider()
      const firstPage: LoadResult<TestItem> = { items: allItems.slice(0, 5), pagination: { currentPage: 1, pageSize: 5, totalItems: 23 } }
      const dataProvider = failingAfter(stateProvider, [firstPage, new Error('page 9 failed')])
      const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
      await flushPromises()

      stateProvider.setValue('page', '9')
      await flushPromises()

      expect(wrapper.find('.failure').text()).toBe('page 9 failed')
      expect(wrapper.attributes('aria-busy')).toBe('false')
    })
  })

  it('opens the last page of an ElasticSearchDataProvider', async () => {
    const stateProvider = storedPage('9')
    const requestedFrom: number[] = []
    const provider = new ElasticSearchDataProvider<TestItem>({
      url: '/search',
      stateProvider,
      httpClient: (_url, body) => {
        const from = (body as { from: number }).from
        requestedFrom.push(from)
        return Promise.resolve({
          hits: {
            total: { value: allItems.length, relation: 'eq' },
            hits: allItems.slice(from, from + 5).map(item => ({ _id: String(item.id), _source: item })),
          },
        })
      },
    })
    provider.setOffsetPagination({ page: 1, pageSize: 5 })

    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: paginationSlot })
    await flushPromises()

    expect(requestedFrom).toEqual([40, 20])
    expect(firstIds(wrapper)).toEqual(['21', '22', '23'])
    expect(stateProvider.getValue('page')).toBe('5')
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
