import { describe, it, expect } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import { Grid, PagePagination, CallbackDataProvider, ArrayDataProvider } from '../src/index'
import type { Column, KeysetPaginationState, LoadResult, PaginationInfo } from '../src/index'

interface TestItem {
  id: number
  name: string
}

interface PaginationScope {
  pagination: PaginationInfo
  setPage: (page: number) => Promise<void>
  keyset: KeysetPaginationState | null
  hasMore: boolean
  loadMore: () => Promise<void>
  loading: boolean
}

const allItems: TestItem[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `Item ${i + 1}` }))
const columns: Column<TestItem>[] = [{ key: 'id', label: 'ID' }, { key: 'name', label: 'Name', sort: 'name' }]
const pageSize = 5

function keysetProvider(failOnCursor?: number): {
  provider: CallbackDataProvider<TestItem>
  requestedCursors: Array<unknown[] | null>
  release: () => void
  hold: () => void
} {
  const requestedCursors: Array<unknown[] | null> = []
  let loaded: TestItem[] = []
  let failures = failOnCursor === undefined ? 0 : 1
  let gate: Promise<void> = Promise.resolve()
  let open: () => void = () => {}
  const provider: CallbackDataProvider<TestItem> = new CallbackDataProvider<TestItem>({
    loadFn: async (_options, keyset): Promise<LoadResult<TestItem>> => {
      const lastId = (keyset?.cursor?.[0] as number | undefined) ?? null
      requestedCursors.push(keyset?.cursor ?? null)
      await gate
      if (lastId === failOnCursor && failures-- > 0) throw new Error('page failed')
      const rest = allItems.filter(item => lastId === null || item.id > lastId)
      const page = rest.slice(0, pageSize)
      loaded = lastId === null ? page : [...loaded, ...page]
      provider.setKeysetPagination({ cursor: [page[page.length - 1].id], pageSize, hasNextPage: rest.length > pageSize })
      return { items: loaded }
    },
    keysetPaginationFn: () => {},
  })
  provider.setKeysetPagination({ cursor: null, pageSize, hasNextPage: false })
  return {
    provider,
    requestedCursors,
    hold: () => { gate = new Promise(resolve => { open = resolve }) },
    release: () => open(),
  }
}

function loadMoreSlot(seen: PaginationScope[] = []): Record<string, (scope: PaginationScope) => unknown> {
  return {
    pagination: (scope: PaginationScope) => {
      seen.push(scope)
      return h('div', { class: 'pager' }, [
        h('span', { class: 'cursor' }, JSON.stringify(scope.keyset?.cursor ?? null)),
        h('span', { class: 'busy' }, String(scope.loading)),
        scope.hasMore
          ? h('button', { type: 'button', class: 'more', disabled: scope.loading, onClick: scope.loadMore }, 'Load more')
          : h('span', { class: 'end' }, 'End'),
      ])
    },
  }
}

describe('Grid #pagination slot for keyset providers', () => {
  it('renders the slot for a provider that has only keyset pagination', async () => {
    const { provider } = keysetProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: loadMoreSlot() })
    await flushPromises()

    expect(wrapper.find('.pager').exists()).toBe(true)
    expect(wrapper.find('.cursor').text()).toBe('[5]')
    expect(wrapper.find('.more').exists()).toBe(true)
  })

  it('loadMore loads the next page with the stored cursor until hasMore turns false', async () => {
    const { provider, requestedCursors } = keysetProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: loadMoreSlot() })
    await flushPromises()

    await wrapper.get('.more').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(10)
    expect(wrapper.find('.cursor').text()).toBe('[10]')

    await wrapper.get('.more').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('tr.grid-row')).toHaveLength(12)
    expect(requestedCursors).toEqual([null, [5], [10]])
    expect(wrapper.find('.more').exists()).toBe(false)
    expect(wrapper.find('.end').exists()).toBe(true)
    expect(wrapper.emitted('loaded')).toHaveLength(3)
  })

  it('passes loading and ignores loadMore while a load is running or when there is no next page', async () => {
    const setup = keysetProvider()
    const seen: PaginationScope[] = []
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: setup.provider, columns, loaderMode: 'overlay' }, slots: loadMoreSlot(seen) })
    await flushPromises()
    expect(wrapper.find('.busy').text()).toBe('false')

    setup.hold()
    void seen[seen.length - 1].loadMore()
    await flushPromises()
    expect(wrapper.find('.busy').text()).toBe('true')
    await seen[seen.length - 1].loadMore()
    expect(setup.requestedCursors).toEqual([null, [5]])

    setup.release()
    await flushPromises()
    await seen[seen.length - 1].loadMore()
    await flushPromises()
    expect(setup.requestedCursors).toEqual([null, [5], [10]])

    await seen[seen.length - 1].loadMore()
    await flushPromises()
    expect(setup.requestedCursors).toEqual([null, [5], [10]])
  })

  it('loadMore never rejects: a failed page emits error, keeps the rows and can be tried again', async () => {
    const { provider, requestedCursors } = keysetProvider(5)
    const seen: PaginationScope[] = []
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: loadMoreSlot(seen) })
    await flushPromises()

    await expect(seen[seen.length - 1].loadMore()).resolves.toBeUndefined()
    await flushPromises()

    expect(wrapper.emitted('error')).toHaveLength(1)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(5)
    expect(wrapper.find('.more').exists()).toBe(true)

    await wrapper.get('.more').trigger('click')
    await flushPromises()

    expect(requestedCursors).toEqual([null, [5], [5]])
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(10)
  })

  it('starts the list again after a sort click', async () => {
    const { provider, requestedCursors } = keysetProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: loadMoreSlot() })
    await flushPromises()
    await wrapper.get('.more').trigger('click')
    await flushPromises()

    await wrapper.get('button.grid-sort-link').trigger('click')
    await flushPromises()

    expect(requestedCursors).toEqual([null, [5], null])
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(5)
    expect(wrapper.find('.cursor').text()).toBe('[5]')
    expect(wrapper.find('.more').exists()).toBe(true)
  })

  it('gives a keyset-only provider pagination info that renders no numbered pager', async () => {
    const { provider } = keysetProvider()
    const seen: PaginationScope[] = []
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: provider, columns },
      slots: {
        pagination: (scope: PaginationScope) => {
          seen.push(scope)
          return h(PagePagination, {
            currentPage: scope.pagination.currentPage,
            totalPages: scope.pagination.totalPages,
            totalItems: scope.pagination.totalItems,
            itemsPerPage: scope.pagination.pageSize,
          })
        },
      },
    })
    await flushPromises()

    expect(seen[seen.length - 1].pagination).toEqual({ currentPage: 1, totalPages: 0, totalItems: 0, pageSize })
    expect(wrapper.find('.grid-pagination').exists()).toBe(false)
  })

  it('does not render the slot for a provider with neither kind of pagination', async () => {
    const provider = new CallbackDataProvider<TestItem>({ loadFn: () => Promise.resolve({ items: allItems }) })
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: loadMoreSlot() })
    await flushPromises()

    expect(wrapper.find('.pager').exists()).toBe(false)
  })
})

describe('Grid #pagination slot for offset providers', () => {
  it('keeps pagination and setPage and adds keyset null, hasMore, loadMore and loading', async () => {
    const provider = new ArrayDataProvider<TestItem>({ items: allItems })
    provider.setOffsetPagination({ page: 1, pageSize })
    const seen: PaginationScope[] = []
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns }, slots: loadMoreSlot(seen) })
    await flushPromises()

    const scope = seen[seen.length - 1]
    expect(scope.pagination).toEqual({ currentPage: 1, totalPages: 3, totalItems: 12, pageSize })
    expect(scope.keyset).toBeNull()
    expect(scope.hasMore).toBe(true)
    expect(scope.loading).toBe(false)
    expect(typeof scope.setPage).toBe('function')

    await wrapper.get('.more').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('tr.grid-row').map(row => row.find('td').text())).toEqual(['6', '7', '8', '9', '10'])

    await wrapper.get('.more').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('tr.grid-row').map(row => row.find('td').text())).toEqual(['11', '12'])
    expect(wrapper.find('.more').exists()).toBe(false)
  })
})
