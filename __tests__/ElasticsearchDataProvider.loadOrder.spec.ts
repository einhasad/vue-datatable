import { describe, it, expect, vi } from 'vitest'
import { computed, h } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { ElasticSearchDataProvider, type ElasticResponse } from '../src/providers/ElasticSearchDataProvider'
import { InMemoryStateProvider } from '../src/state/InMemoryStateProvider'
import { QueryParamsStateProvider } from '../src/state/QueryParamsStateProvider'
import { Grid, PagePagination } from '../src/index'
import type { Column, PaginationInfo } from '../src/types'
import { createMockRouter } from './helpers'

interface Doc {
  id: number
  name: string
}

function esResponse(docs: Doc[], total: number, aggregations?: Record<string, unknown>): ElasticResponse<Doc> {
  return {
    hits: {
      total: { value: total, relation: 'eq' },
      hits: docs.map(doc => ({ _id: String(doc.id), _source: doc }))
    },
    aggregations
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const alice: Doc = { id: 1, name: 'Alice' }
const bob: Doc = { id: 2, name: 'Bob' }
const columns: Column<Doc>[] = [{ key: 'name', label: 'Name' }]

describe('ElasticSearchDataProvider: superseded responses', () => {
  it('keeps the rows, total and aggregations of the newest load when an older response arrives last', async () => {
    const older = deferred<ElasticResponse<Doc>>()
    const newer = deferred<ElasticResponse<Doc>>()
    const httpClient = vi.fn()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise)
    const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient })

    const olderLoad = provider.load()
    const newerLoad = provider.load()
    newer.resolve(esResponse([bob], 7, { byName: { buckets: ['newer'] } }))
    await newerLoad
    older.resolve(esResponse([alice], 99, { byName: { buckets: ['older'] } }))
    const olderResult = await olderLoad

    expect(provider.getCurrentItems()).toEqual([bob])
    expect(provider.getTotalHits()).toBe(7)
    expect(provider.getAggregations()).toEqual({ byName: { buckets: ['newer'] } })
    expect(olderResult.items).toEqual([alice])
  })

  it('stays loading until the newest load has finished', async () => {
    const older = deferred<ElasticResponse<Doc>>()
    const newer = deferred<ElasticResponse<Doc>>()
    const httpClient = vi.fn()
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise)
    const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient })

    const olderLoad = provider.load()
    const newerLoad = provider.load()
    older.resolve(esResponse([alice], 1))
    await olderLoad

    expect(provider.isLoading()).toBe(true)
    expect(provider.getCurrentItems()).toEqual([])

    newer.resolve(esResponse([bob], 1))
    await newerLoad

    expect(provider.isLoading()).toBe(false)
    expect(provider.getCurrentItems()).toEqual([bob])
  })

  it('ignores the failure of a superseded load', async () => {
    const older = deferred<ElasticResponse<Doc>>()
    const httpClient = vi.fn()
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(esResponse([bob], 1))
    const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient })

    const olderLoad = provider.load()
    await provider.load()
    older.reject(new Error('older failed'))

    await expect(olderLoad).rejects.toThrow('older failed')
    expect(provider.isLoading()).toBe(false)
    expect(provider.getCurrentItems()).toEqual([bob])
  })
})

describe('ElasticSearchDataProvider: reactive total', () => {
  it('re-evaluates a computed over getOffsetPagination() when a load brings the total', async () => {
    const provider = new ElasticSearchDataProvider<Doc>({
      url: '/search',
      pageSize: 10,
      httpClient: vi.fn().mockResolvedValue(esResponse([alice, bob], 45))
    })
    const totalPages = computed(() => provider.getOffsetPagination()?.totalPages)

    expect(totalPages.value).toBe(0)
    await provider.load()

    expect(totalPages.value).toBe(5)
  })

  it('shows the pager in the Grid after the first load without touching the pagination state', async () => {
    const provider = new ElasticSearchDataProvider<Doc>({
      url: '/search',
      pageSize: 1,
      httpClient: vi.fn().mockResolvedValue(esResponse([alice], 3))
    })

    const wrapper = mount(Grid as never, {
      props: { dataProvider: provider, columns },
      slots: {
        pagination: ({ pagination, setPage }: { pagination: PaginationInfo; setPage: (page: number) => Promise<void> }) =>
          h(PagePagination, {
            currentPage: pagination.currentPage,
            totalPages: pagination.totalPages,
            totalItems: pagination.totalItems,
            itemsPerPage: pagination.pageSize,
            showSummary: true,
            onPageChange: setPage
          })
      }
    })
    await flushPromises()

    expect(wrapper.find('[data-qa="grid-page-3"]').exists()).toBe(true)
    expect(wrapper.find('[data-qa="grid-items-total"]').text()).toBe('3')
  })
})

describe('ElasticSearchDataProvider: defaultSort', () => {
  it('keeps the sort the state provider already holds', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setSort('name', 'asc')
    const httpClient = vi.fn().mockResolvedValue(esResponse([alice], 1))

    const provider = new ElasticSearchDataProvider<Doc>({
      url: '/search',
      httpClient,
      stateProvider,
      defaultSort: [{ timestamp: 'desc' }]
    })
    await provider.load()

    expect(provider.getSort()).toEqual({ field: 'name', order: 'asc' })
    expect(httpClient).toHaveBeenCalledWith('/search', expect.objectContaining({
      sort: [{ name: 'asc' }, { _id: 'desc' }]
    }))
  })

  it('keeps the sort restored from the URL and leaves the URL alone', () => {
    const router = createMockRouter({ 'search-sort': '-name' })

    const provider = new ElasticSearchDataProvider<Doc>({
      url: '/search',
      httpClient: vi.fn(),
      stateProvider: new QueryParamsStateProvider({ router }),
      defaultSort: [{ timestamp: 'desc' }]
    })

    expect(provider.getSort()).toEqual({ field: 'name', order: 'desc' })
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('writes defaultSort into a state provider that holds no sort', () => {
    const stateProvider = new InMemoryStateProvider()

    new ElasticSearchDataProvider<Doc>({
      url: '/search',
      httpClient: vi.fn(),
      stateProvider,
      defaultSort: [{ timestamp: 'desc' }]
    })

    expect(stateProvider.getSort()).toEqual({ field: 'timestamp', order: 'desc' })
  })
})

describe('ElasticSearchDataProvider: refresh keeps the rows', () => {
  it('keeps the rows of the last load until the refresh has answered', async () => {
    const reload = deferred<ElasticResponse<Doc>>()
    const httpClient = vi.fn()
      .mockResolvedValueOnce(esResponse([alice], 1))
      .mockReturnValueOnce(reload.promise)
    const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient })
    await provider.load()

    const refreshed = provider.refresh()
    expect(provider.isLoading()).toBe(true)
    expect(provider.getCurrentItems()).toEqual([alice])

    reload.resolve(esResponse([bob], 1))
    await refreshed

    expect(provider.getCurrentItems()).toEqual([bob])
  })

  it('keeps the rows when the refresh fails', async () => {
    const httpClient = vi.fn()
      .mockResolvedValueOnce(esResponse([alice], 1))
      .mockRejectedValueOnce(new Error('503'))
    const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient })
    await provider.load()

    await expect(provider.refresh()).rejects.toThrow('503')

    expect(provider.getCurrentItems()).toEqual([alice])
  })

  it('keeps the rows under the Grid overlay while a reload runs', async () => {
    const reload = deferred<ElasticResponse<Doc>>()
    const httpClient = vi.fn()
      .mockResolvedValueOnce(esResponse([alice], 1))
      .mockReturnValueOnce(reload.promise)
    const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient })
    const wrapper = mount(Grid as never, { props: { dataProvider: provider, columns, loaderMode: 'overlay' } })
    await flushPromises()

    const refreshed = provider.refresh()
    await flushPromises()

    expect(wrapper.find('[data-qa="grid-overlay"]').classes()).toContain('grid-overlay--active')
    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(1)

    reload.resolve(esResponse([bob], 1))
    await refreshed
  })
})
