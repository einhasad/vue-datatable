import { describe, it, expect, vi } from 'vitest'
import { createSSRApp, defineComponent, h, onMounted } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { mount, flushPromises } from '@vue/test-utils'
import {
  CallbackDataProvider,
  ElasticSearchDataProvider,
  Grid,
  InMemoryStateProvider,
  useGridDataProvider,
  useGridState,
  useInfiniteScroll,
  type Column,
  type ElasticQuery,
  type LoadOptions,
  type LoadResult,
  type OffsetPaginationState
} from '../src/index'

interface Row {
  id: number
}

const columns: Column<Row>[] = [{ key: 'id', label: 'ID' }]
const emptyHits = { hits: { total: { value: 0, relation: 'eq' }, hits: [] } }

function callbackProvider(stateProvider = new InMemoryStateProvider()) {
  const loadFn = vi.fn(
    async (_options: LoadOptions, _keyset: unknown, _offset: OffsetPaginationState | null): Promise<LoadResult<Row>> =>
      ({ items: [{ id: 1 }], pagination: { totalItems: 100 } })
  )
  const provider = new CallbackDataProvider<Row>({ loadFn, stateProvider, offsetPaginationFn: () => {} })
  provider.setOffsetPagination({ page: 1, pageSize: 10 })
  return { provider, loadFn, stateProvider }
}

function mountWithToolbar(dataProvider: unknown, toolbarChild: ReturnType<typeof defineComponent>, props: Record<string, unknown> = {}) {
  return mount(Grid as never, {
    props: { dataProvider, columns, ...props },
    slots: { toolbar: () => h(toolbarChild) }
  })
}

const StatusDefault = defineComponent({
  setup() {
    useGridState({ required: true }).setFilter('status', 'ACTIVE')
    return () => h('span', 'status filter')
  }
})

describe('Grid initial load', () => {
  it('loads once when a toolbar child writes a filter in setup, with that filter', async () => {
    const { provider, loadFn } = callbackProvider()

    mountWithToolbar(provider, StatusDefault)
    await flushPromises()

    expect(loadFn).toHaveBeenCalledOnce()
    expect(loadFn.mock.calls[0][0].searchParams).toEqual({ status: 'ACTIVE' })
  })

  it('sends one Elasticsearch request that carries the filter written in setup and the clause registered in onMounted', async () => {
    const httpClient = vi.fn().mockResolvedValue(emptyHits)
    const provider = new ElasticSearchDataProvider<Row>({ url: '/search', httpClient })
    const StatusField = defineComponent({
      setup() {
        const elastic = useGridDataProvider<Row>({ required: true }) as ElasticSearchDataProvider<Row>
        useGridState({ required: true }).setFilter('status', 'ACTIVE')
        onMounted(() => elastic.registerClause('status', value => ({ term: { status: value } })))
        return () => h('span', 'status filter')
      }
    })

    mountWithToolbar(provider, StatusField)
    await flushPromises()

    expect(httpClient).toHaveBeenCalledOnce()
    expect((httpClient.mock.calls[0][1] as ElasticQuery).post_filter).toEqual({
      bool: { must: [{ term: { status: 'ACTIVE' } }] }
    })
  })

  it('loads once when a toolbar child writes a filter in onMounted', async () => {
    const { provider, loadFn } = callbackProvider()
    const LateDefault = defineComponent({
      setup() {
        const state = useGridState({ required: true })
        onMounted(() => state.setFilter('status', 'ACTIVE'))
        return () => h('span')
      }
    })

    mountWithToolbar(provider, LateDefault)
    await flushPromises()

    expect(loadFn).toHaveBeenCalledOnce()
    expect(loadFn.mock.calls[0][0].searchParams).toEqual({ status: 'ACTIVE' })
  })

  it('loads once with the sort a toolbar child writes in setup', async () => {
    const { provider, loadFn } = callbackProvider()
    const SortDefault = defineComponent({
      setup() {
        useGridState({ required: true }).setSort('id', 'desc')
        return () => h('span')
      }
    })

    mountWithToolbar(provider, SortDefault)
    await flushPromises()

    expect(loadFn).toHaveBeenCalledOnce()
    expect(loadFn.mock.calls[0][0]).toMatchObject({ sortField: 'id', sortOrder: 'desc' })
    expect(provider.getSort()).toEqual({ field: 'id', order: 'desc' })
  })

  it('keeps the page restored from the state when a filter gets its default before the first load', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', '3')
    const { provider, loadFn } = callbackProvider(stateProvider)

    mountWithToolbar(provider, StatusDefault)
    await flushPromises()

    expect(loadFn).toHaveBeenCalledOnce()
    expect(loadFn.mock.calls[0][2]).toMatchObject({ page: 3 })
    expect(stateProvider.getValue('page')).toBe('3')
  })

  it('opens the page a toolbar child writes into the state before the first load', async () => {
    const { provider, loadFn } = callbackProvider()
    const PageDefault = defineComponent({
      setup() {
        useGridState({ required: true }).setValue('page', '4')
        return () => h('span')
      }
    })

    mountWithToolbar(provider, PageDefault)
    await flushPromises()

    expect(loadFn).toHaveBeenCalledOnce()
    expect(loadFn.mock.calls[0][2]).toMatchObject({ page: 4 })
  })

  it('reloads from the first page when a filter changes after the first load, as before', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('page', '3')
    const { provider, loadFn } = callbackProvider(stateProvider)
    mountWithToolbar(provider, StatusDefault)
    await flushPromises()

    stateProvider.setFilter('status', 'CLOSED')
    await flushPromises()

    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(loadFn.mock.calls[1][0].searchParams).toEqual({ status: 'CLOSED' })
    expect(loadFn.mock.calls[1][2]).toMatchObject({ page: 1 })
  })

  it('reloads for a filter change that arrives while the first load is still running', async () => {
    const stateProvider = new InMemoryStateProvider()
    const { provider, loadFn } = callbackProvider(stateProvider)
    mountWithToolbar(provider, StatusDefault)
    expect(loadFn).toHaveBeenCalledOnce()

    stateProvider.setFilter('status', 'CLOSED')
    await flushPromises()

    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(loadFn.mock.calls[1][0].searchParams).toEqual({ status: 'CLOSED' })
  })

  it('with autoLoad off it still loads for a filter a toolbar child writes in setup, as before', async () => {
    const { provider, loadFn } = callbackProvider()

    mountWithToolbar(provider, StatusDefault, { autoLoad: false })
    await flushPromises()

    expect(loadFn).toHaveBeenCalledOnce()
    expect(loadFn.mock.calls[0][0].searchParams).toEqual({ status: 'ACTIVE' })
  })

  it('loads the first page of a useInfiniteScroll list once', async () => {
    const { provider, loadFn } = callbackProvider()
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })

    const wrapper = mountWithToolbar(scroll.dataProvider, StatusDefault)
    await flushPromises()

    expect(loadFn).toHaveBeenCalledOnce()
    expect(loadFn.mock.calls[0][0].searchParams).toEqual({ status: 'ACTIVE' })
    expect(loadFn.mock.calls[0][2]).toMatchObject({ page: 1 })
    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(1)
  })

  it('keeps a composite cursor from the state and sends one request', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setValue('after-by_part', '{"part":"b"}')
    const httpClient = vi.fn().mockResolvedValue(emptyHits)
    const provider = new ElasticSearchDataProvider<Row>({
      url: '/search',
      httpClient,
      stateProvider,
      aggregations: { by_part: { composite: { size: 2, sources: [{ part: { terms: { field: 'part' } } }] } } },
      compositeCursors: ['by_part']
    })

    mountWithToolbar(provider, StatusDefault)
    await flushPromises()

    expect(httpClient).toHaveBeenCalledOnce()
    const sent = httpClient.mock.calls[0][1] as { aggs: { by_part: { composite: { after?: unknown } } } }
    expect(sent.aggs.by_part.composite.after).toEqual({ part: 'b' })
    expect(stateProvider.getValue('after-by_part')).toBe('{"part":"b"}')
  })

  it('drops a keyset cursor when a filter changes after the first load, as before', async () => {
    const requested: Array<unknown[] | null> = []
    const stateProvider = new InMemoryStateProvider()
    const provider = new CallbackDataProvider<Row>({
      stateProvider,
      loadFn: async (_options, keyset) => {
        requested.push(keyset?.cursor ?? null)
        return { items: [{ id: 1 }], keyset: { cursor: [1], hasNextPage: true } }
      },
      keysetPaginationFn: () => {}
    })
    provider.setKeysetPagination({ cursor: null, pageSize: 10, hasNextPage: false })
    mountWithToolbar(provider, StatusDefault)
    await flushPromises()
    expect(requested).toEqual([null])

    stateProvider.setFilter('status', 'CLOSED')
    await flushPromises()

    expect(requested).toEqual([null, null])
  })

  it('does not load during server rendering', async () => {
    const { provider, loadFn } = callbackProvider()
    const app = createSSRApp({
      render: () => h(Grid as never, { dataProvider: provider, columns }, { toolbar: () => h(StatusDefault) })
    })

    const html = await renderToString(app)

    expect(loadFn).not.toHaveBeenCalled()
    expect(html).toContain('status filter')
  })
})
