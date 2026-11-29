import { describe, it, expect, vi } from 'vitest'
import { computed, h, nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import {
  ElasticSearchDataProvider,
  type ElasticQuery,
  type ElasticResponse,
  type ElasticsearchDataProviderConfig
} from '../src/providers/ElasticSearchDataProvider'
import { InMemoryStateProvider } from '../src/state/InMemoryStateProvider'
import { QueryParamsStateProvider } from '../src/state/QueryParamsStateProvider'
import { Grid, ResetButton, toQueryParams } from '../src/index'
import type { Column } from '../src/types'
import { createMockRouter } from './helpers'

interface Doc {
  id: number
}

type AfterKey = Record<string, unknown>

const PAGE = 2
const columns: Column<Doc>[] = [{ key: 'id', label: 'ID' }]

function byPart(extra: Record<string, unknown> = {}) {
  return { composite: { size: PAGE, sources: [{ part: { terms: { field: 'part' } } }], ...extra } }
}

function bucketsResponse(parts: string[], aggregation = 'by_part'): ElasticResponse<Doc> {
  const last = parts[parts.length - 1]
  return {
    hits: { total: { value: 0, relation: 'eq' }, hits: [] },
    aggregations: {
      [aggregation]: {
        buckets: parts.map(part => ({ key: { part }, doc_count: 1 })),
        ...(last === undefined ? {} : { after_key: { part: last } })
      }
    }
  }
}

function setup(config: Partial<ElasticsearchDataProviderConfig<Doc>> = {}) {
  const stateProvider = config.stateProvider ?? new InMemoryStateProvider()
  const httpClient = vi.fn().mockResolvedValue(bucketsResponse(['a', 'b']))
  const provider = new ElasticSearchDataProvider<Doc>({
    url: '/search',
    httpClient,
    stateProvider,
    aggregations: { by_part: byPart() },
    compositeCursors: ['by_part'],
    ...config
  })
  const sentBody = (call = httpClient.mock.calls.length - 1): ElasticQuery => httpClient.mock.calls[call][1] as ElasticQuery
  const sentAfter = (call?: number, aggregation = 'by_part'): AfterKey | undefined => {
    const agg = sentBody(call).aggs?.[aggregation] as { composite: { after?: AfterKey } }
    return agg.composite.after
  }
  return { provider, stateProvider, httpClient, sentBody, sentAfter }
}

describe('ElasticSearchDataProvider: identical requests of one tick', () => {
  it('sends one request and gives both callers its result', async () => {
    const { provider, httpClient } = setup()

    const first = provider.load()
    const second = provider.refresh()
    const [firstResult, secondResult] = await Promise.all([first, second])

    expect(httpClient).toHaveBeenCalledOnce()
    expect(secondResult).toEqual(firstResult)
    expect(provider.isLoading()).toBe(false)
  })

  it('sends a new request in a later tick, also while the first is in flight', async () => {
    const { provider, httpClient } = setup()

    const first = provider.load()
    await nextTick()
    await Promise.all([first, provider.load()])

    expect(httpClient).toHaveBeenCalledTimes(2)
  })

  it('rejects both callers and keeps one error when the shared request fails', async () => {
    const { provider, httpClient } = setup()
    httpClient.mockRejectedValue(new Error('search is down'))

    const outcomes = await Promise.allSettled([provider.load(), provider.load()])

    expect(httpClient).toHaveBeenCalledOnce()
    expect(outcomes.map(outcome => outcome.status)).toEqual(['rejected', 'rejected'])
    expect(provider.getError()?.message).toBe('search is down')
    expect(provider.isLoading()).toBe(false)
  })

  it('sends every request of a provider without compositeCursors', async () => {
    const httpClient = vi.fn().mockResolvedValue(bucketsResponse(['a', 'b']))
    const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient })

    await Promise.all([provider.load(), provider.load()])

    expect(httpClient).toHaveBeenCalledTimes(2)
  })

  it('sends both requests when their bodies differ', async () => {
    const { provider, httpClient } = setup()

    const first = provider.load()
    provider.setElasticQuery({ match: { title: 'lamp' } })
    await Promise.all([first, provider.load()])

    expect(httpClient).toHaveBeenCalledTimes(2)
  })
})

describe('ElasticSearchDataProvider: composite cursor', () => {
  it('sends no after on the first page and reports the next cursor from after_key', async () => {
    const { provider, sentAfter } = setup()

    await provider.load()

    expect(sentAfter()).toBeUndefined()
    expect(provider.getCompositePagination()).toEqual({
      after: null,
      next: { part: 'b' },
      hasNextPage: true,
      hasPreviousPage: false
    })
  })

  it('has no next page when the response holds fewer buckets than the composite size', async () => {
    const { provider, httpClient } = setup()
    httpClient.mockResolvedValue(bucketsResponse(['a']))

    await provider.load()

    expect(provider.getCompositePagination()).toMatchObject({ next: null, hasNextPage: false })
  })

  it('counts a page as full at 10 buckets, the Elasticsearch default, when the composite has no size', async () => {
    const withoutSize = { composite: { sources: [{ part: { terms: { field: 'part' } } }] } }
    const { provider, httpClient } = setup({ aggregations: { by_part: withoutSize } })
    const parts = (count: number): string[] => Array.from({ length: count }, (_, index) => `part-${index}`)

    httpClient.mockResolvedValue(bucketsResponse(parts(10)))
    await provider.load()
    expect(provider.getCompositePagination()).toMatchObject({ next: { part: 'part-9' }, hasNextPage: true })

    httpClient.mockResolvedValue(bucketsResponse(parts(7)))
    await provider.load()
    expect(provider.getCompositePagination()).toMatchObject({ next: null, hasNextPage: false })
  })

  it('has no next page when the response has no after_key', async () => {
    const { provider, httpClient } = setup()
    httpClient.mockResolvedValue(bucketsResponse([]))

    await provider.load()

    expect(provider.getCompositePagination()).toMatchObject({ next: null, hasNextPage: false })
  })

  it('nextCompositePage stores the cursor in the state provider and sends it as composite.after', async () => {
    const { provider, stateProvider, httpClient, sentAfter } = setup()
    await provider.load()
    httpClient.mockResolvedValue(bucketsResponse(['c', 'd']))

    await provider.nextCompositePage()

    expect(stateProvider.getValue('after-by_part')).toBe('{"part":"b"}')
    expect(sentAfter()).toEqual({ part: 'b' })
    expect(httpClient).toHaveBeenCalledTimes(2)
    expect(provider.getCompositePagination()).toEqual({
      after: { part: 'b' },
      next: { part: 'd' },
      hasNextPage: true,
      hasPreviousPage: true
    })
  })

  it('nextCompositePage sends nothing when there is no next page', async () => {
    const { provider, stateProvider, httpClient } = setup()
    httpClient.mockResolvedValue(bucketsResponse(['a']))
    await provider.load()

    await provider.nextCompositePage()

    expect(httpClient).toHaveBeenCalledOnce()
    expect(stateProvider.getValue('after-by_part')).toBeNull()
  })

  it('nextCompositePage does nothing while a load runs', async () => {
    const { provider, stateProvider, httpClient } = setup()
    await provider.load()
    let answer!: (response: ElasticResponse<Doc>) => void
    httpClient.mockReturnValueOnce(new Promise<ElasticResponse<Doc>>(resolve => { answer = resolve }))
    const running = provider.load()

    await provider.nextCompositePage()

    expect(httpClient).toHaveBeenCalledTimes(2)
    expect(stateProvider.getValue('after-by_part')).toBeNull()
    answer(bucketsResponse(['a', 'b']))
    await running
  })

  it('nextCompositePage and firstCompositePage resolve when the request fails and leave the error in getError', async () => {
    const { provider, stateProvider, httpClient } = setup()
    await provider.load()
    httpClient.mockRejectedValue(new Error('search is down'))

    await expect(provider.nextCompositePage()).resolves.toBeUndefined()

    expect(provider.getError()?.message).toBe('search is down')
    expect(stateProvider.getValue('after-by_part')).toBe('{"part":"b"}')

    await expect(provider.firstCompositePage()).resolves.toBeUndefined()

    expect(provider.getError()?.message).toBe('search is down')
    expect(stateProvider.getValue('after-by_part')).toBeNull()
  })

  it('nextCompositePage asks for the same page again after it failed', async () => {
    const { provider, httpClient, sentAfter } = setup()
    await provider.load()
    httpClient.mockRejectedValueOnce(new Error('search is down'))
    await provider.nextCompositePage()
    httpClient.mockResolvedValue(bucketsResponse(['c', 'd']))

    await provider.nextCompositePage()

    expect(sentAfter()).toEqual({ part: 'b' })
    expect(provider.getError()).toBeNull()
    expect(provider.getCompositePagination()).toMatchObject({ after: { part: 'b' }, next: { part: 'd' } })
  })

  it('firstCompositePage removes the cursor and loads the first page', async () => {
    const { provider, stateProvider, httpClient, sentAfter } = setup()
    await provider.load()
    await provider.nextCompositePage()

    await provider.firstCompositePage()

    expect(stateProvider.getValue('after-by_part')).toBeNull()
    expect(sentAfter()).toBeUndefined()
    expect(httpClient).toHaveBeenCalledTimes(3)
    expect(provider.getCompositePagination()).toMatchObject({ after: null, hasPreviousPage: false })
  })

  it('opens the page of a cursor that is already in the URL', async () => {
    const router = createMockRouter({ 'search-after-by_part': '{"part":"b"}' })
    const { provider, sentAfter } = setup({ stateProvider: new QueryParamsStateProvider({ router }) })

    await provider.load()

    expect(sentAfter()).toEqual({ part: 'b' })
    expect(provider.getCompositePagination()).toMatchObject({ after: { part: 'b' }, hasPreviousPage: true })
  })

  it('writes the cursor into the URL', async () => {
    const router = createMockRouter()
    const { provider } = setup({ stateProvider: new QueryParamsStateProvider({ router }) })
    await provider.load()

    await provider.nextCompositePage()

    expect(router.currentRoute.value.query['search-after-by_part']).toBe('{"part":"b"}')
  })

  it('ignores a cursor in the state that is not a JSON object', async () => {
    const { provider, stateProvider, sentAfter } = setup()
    stateProvider.setValue('after-by_part', 'not json')

    await provider.load()

    expect(sentAfter()).toBeUndefined()
    expect(provider.getCompositePagination()).toMatchObject({ after: null, hasPreviousPage: false })
  })

  it('does not write the cursor into the aggregation config and overrides an after set there', async () => {
    const { provider, sentAfter } = setup({ aggregations: { by_part: byPart({ after: { part: 'manual' } }) } })

    await provider.load()
    expect(sentAfter()).toBeUndefined()

    await provider.nextCompositePage()

    expect(sentAfter()).toEqual({ part: 'b' })
    expect(provider.getAggregationConfig()).toEqual({ by_part: byPart({ after: { part: 'manual' } }) })
  })

  it('keeps sub-aggregations and other aggregations as configured', async () => {
    const totals = { sum: { field: 'quantity' } }
    const { provider, sentBody } = setup({
      aggregations: { by_part: { ...byPart(), aggs: { quantity: totals } }, all_quantity: totals }
    })
    await provider.load()

    await provider.nextCompositePage()

    expect(sentBody().aggs).toEqual({
      by_part: { composite: { ...byPart().composite, after: { part: 'b' } }, aggs: { quantity: totals } },
      all_quantity: totals
    })
  })

  it('pages an aggregation that the post filter wraps', async () => {
    const { provider, httpClient, sentBody } = setup({ alwaysFilters: [{ term: { deleted: false } }] })
    const wrapped = (parts: string[]): ElasticResponse<Doc> => ({
      hits: { total: { value: 0, relation: 'eq' }, hits: [] },
      aggregations: { by_part: { doc_count: 9, by_part: bucketsResponse(parts).aggregations?.by_part } }
    })
    httpClient.mockResolvedValue(wrapped(['a', 'b']))
    await provider.load()
    expect(provider.getCompositePagination()).toMatchObject({ next: { part: 'b' }, hasNextPage: true })

    await provider.nextCompositePage()

    const sent = sentBody().aggs?.by_part as { aggs: { by_part: { composite: { after: AfterKey } } } }
    expect(sent.aggs.by_part.composite.after).toEqual({ part: 'b' })
  })

  it('keeps one cursor per aggregation', async () => {
    const { provider, stateProvider, httpClient, sentAfter } = setup({
      aggregations: { by_part: byPart(), by_owner: byPart() },
      compositeCursors: ['by_part', 'by_owner']
    })
    httpClient.mockResolvedValue({
      hits: { total: { value: 0, relation: 'eq' }, hits: [] },
      aggregations: {
        ...bucketsResponse(['a', 'b'], 'by_part').aggregations,
        ...bucketsResponse(['x', 'y'], 'by_owner').aggregations
      }
    })
    await provider.load()

    await provider.nextCompositePage('by_owner')

    expect(stateProvider.getValue('after-by_owner')).toBe('{"part":"y"}')
    expect(stateProvider.getValue('after-by_part')).toBeNull()
    expect(sentAfter(undefined, 'by_owner')).toEqual({ part: 'y' })
    expect(sentAfter(undefined, 'by_part')).toBeUndefined()
    expect(provider.getCompositePagination('by_part')).toMatchObject({ after: null, next: { part: 'b' } })
    expect(provider.getCompositePagination('by_owner')).toMatchObject({ after: { part: 'y' }, hasPreviousPage: true })
  })

  it('returns null for an aggregation that is not listed in compositeCursors', async () => {
    const { provider } = setup()
    await provider.load()

    expect(provider.getCompositePagination('other')).toBeNull()
    expect(new ElasticSearchDataProvider({ url: '/search', httpClient: vi.fn() }).getCompositePagination()).toBeNull()
  })

  it('is reactive', async () => {
    const { provider } = setup()
    const hasNext = computed(() => provider.getCompositePagination()?.hasNextPage ?? false)

    expect(hasNext.value).toBe(false)
    await provider.load()

    expect(hasNext.value).toBe(true)
  })

  it('ignores the after_key of a superseded response', async () => {
    const { provider, httpClient } = setup()
    let resolveOlder!: (response: ElasticResponse<Doc>) => void
    httpClient
      .mockReturnValueOnce(new Promise<ElasticResponse<Doc>>(resolve => { resolveOlder = resolve }))
      .mockResolvedValueOnce(bucketsResponse(['c', 'd']))

    const older = provider.load()
    provider.setElasticQuery({ match: { title: 'lamp' } })
    await provider.load()
    resolveOlder(bucketsResponse(['a', 'b']))
    await older

    expect(provider.getCompositePagination()).toMatchObject({ next: { part: 'd' } })
  })

  it('leaves the cursor keys out of the clauses and sends them to no filter', async () => {
    const clause = vi.fn((value: unknown) => ({ term: { after: value } }))
    const { provider, sentBody } = setup({ clauses: { status: clause } })
    await provider.load()

    await provider.nextCompositePage()

    expect(clause).not.toHaveBeenCalled()
    expect(sentBody()).not.toHaveProperty('post_filter')
  })
})

describe('ElasticSearchDataProvider: getAggregation', () => {
  it('returns one aggregation of the last response', async () => {
    const { provider } = setup()

    expect(provider.getAggregation('by_part')).toBeUndefined()
    await provider.load()

    expect(provider.getAggregation<{ buckets: unknown[] }>('by_part')?.buckets).toHaveLength(2)
    expect(provider.getAggregation('missing')).toBeUndefined()
  })

  it('unwraps the filter aggregation a post filter adds', async () => {
    const { provider, httpClient } = setup()
    provider.setPostFilter({ term: { deleted: false } })
    const inner = bucketsResponse(['a', 'b']).aggregations?.by_part
    httpClient.mockResolvedValue({
      hits: { total: { value: 0, relation: 'eq' }, hits: [] },
      aggregations: { by_part: { doc_count: 9, by_part: inner } }
    })

    await provider.load()

    expect(provider.getAggregation('by_part')).toBe(inner)
  })

  describe('an aggregation named like a key of its own result', () => {
    const noHits = { total: { value: 0, relation: 'eq' }, hits: [] }
    const results: Record<string, Record<string, unknown>> = {
      value: { value: 12.5 },
      buckets: { doc_count_error_upper_bound: 0, sum_other_doc_count: 0, buckets: [{ key: 'a', doc_count: 2 }] },
      doc_count: { doc_count: 7 },
      after_key: { after_key: { part: 'b' }, buckets: [{ key: { part: 'b' }, doc_count: 1 }] },
    }
    const names = Object.keys(results)

    function metrics(config: Partial<ElasticsearchDataProviderConfig<Doc>> = {}) {
      return setup({
        compositeCursors: [],
        aggregations: {
          value: { avg: { field: 'price' } },
          buckets: { terms: { field: 'part' } },
          doc_count: { filter: { term: { open: true } } },
          after_key: byPart(),
        },
        ...config,
      })
    }

    it('is returned whole when the request had no post filter', async () => {
      const { provider, httpClient } = metrics()
      httpClient.mockResolvedValue({ hits: noHits, aggregations: results })

      await provider.load()

      expect(names.map(name => provider.getAggregation(name))).toEqual(names.map(name => results[name]))
    })

    it('is returned whole by the static helper inside rows()', async () => {
      const seen: unknown[] = []
      const { provider, httpClient } = metrics({
        rows: (response) => {
          seen.push(...names.map(name => ElasticSearchDataProvider.aggregation(response, name)))
          return []
        },
      })
      httpClient.mockResolvedValue({ hits: noHits, aggregations: results })

      await provider.load()

      expect(seen).toEqual(names.map(name => results[name]))
    })

    it('is unwrapped when the provider wrapped it in its post filter', async () => {
      const wrappedNames = ['value', 'buckets', 'after_key']
      const { provider, httpClient, sentBody } = metrics()
      provider.setPostFilter({ term: { deleted: false } })
      httpClient.mockResolvedValue({
        hits: noHits,
        aggregations: Object.fromEntries(wrappedNames.map(name => [name, { doc_count: 9, [name]: results[name] }])),
      })

      await provider.load()

      expect(sentBody().aggs?.value).toEqual({ filter: { term: { deleted: false } }, aggs: { value: { avg: { field: 'price' } } } })
      expect(wrappedNames.map(name => provider.getAggregation(name))).toEqual(wrappedNames.map(name => results[name]))
    })
  })

  it('returns a filter aggregation of your own whole, also when its sub-aggregation has the same name', async () => {
    const ownFilter = { filter: { term: { open: true } }, aggs: { open_parts: { terms: { field: 'part' } } } }
    const { provider, httpClient } = setup({ compositeCursors: [], aggregations: { open_parts: ownFilter } })
    const result = { doc_count: 4, open_parts: { buckets: [{ key: 'a', doc_count: 4 }] } }
    httpClient.mockResolvedValue({ hits: { total: { value: 0, relation: 'eq' }, hits: [] }, aggregations: { open_parts: result } })

    await provider.load()

    expect(provider.getAggregation('open_parts')).toBe(result)
  })

  it('returns a global aggregation whole next to a post filter', async () => {
    const { provider, httpClient, sentBody } = setup({
      compositeCursors: [],
      aggregations: { all: { global: {}, aggs: { all: { value_count: { field: 'id' } } } }, by_part: byPart() },
    })
    provider.setPostFilter({ term: { deleted: false } })
    const all = { doc_count: 50, all: { value: 50 } }
    const inner = bucketsResponse(['a']).aggregations?.by_part
    httpClient.mockResolvedValue({
      hits: { total: { value: 0, relation: 'eq' }, hits: [] },
      aggregations: { all, by_part: { doc_count: 9, by_part: inner } },
    })

    await provider.load()

    expect(sentBody().aggs?.all).toEqual({ global: {}, aggs: { all: { value_count: { field: 'id' } } } })
    expect(provider.getAggregation('all')).toBe(all)
    expect(provider.getAggregation('by_part')).toBe(inner)
  })

  it('returns the aggregation as it is when the server did not answer with the wrapper', async () => {
    const { provider, httpClient } = setup()
    provider.setPostFilter({ term: { deleted: false } })
    const flat = bucketsResponse(['a', 'b']).aggregations?.by_part
    httpClient.mockResolvedValue({ hits: { total: { value: 0, relation: 'eq' }, hits: [] }, aggregations: { by_part: flat } })

    await provider.load()

    expect(provider.getAggregation('by_part')).toBe(flat)
  })

  it('loads a response whose aggregations value is not an object', async () => {
    const { provider, httpClient } = setup()
    httpClient.mockResolvedValue({ hits: { total: { value: 0, relation: 'eq' }, hits: [] }, aggregations: 'none' })

    await expect(provider.load()).resolves.toEqual({ items: [] })
    expect(provider.getAggregation('by_part')).toBeUndefined()
  })

  it('is reactive, like getAggregations', async () => {
    const { provider } = setup()
    const bucketCount = computed(() => provider.getAggregation<{ buckets: unknown[] }>('by_part')?.buckets.length ?? 0)
    const names = computed(() => Object.keys(provider.getAggregations() ?? {}))

    expect(bucketCount.value).toBe(0)
    await provider.load()

    expect(bucketCount.value).toBe(2)
    expect(names.value).toEqual(['by_part'])
  })
})

describe('ElasticSearchDataProvider: rows from buckets', () => {
  interface PartBucket {
    key: { part: string }
    doc_count: number
  }

  const partRows = (response: ElasticResponse): Doc[] =>
    (ElasticSearchDataProvider.aggregation<{ buckets: PartBucket[] }>(response, 'by_part')?.buckets ?? [])
      .map(bucket => ({ id: bucket.key.part.charCodeAt(0) }))

  it('builds the rows with the rows option instead of taking the hits', async () => {
    const { provider, httpClient } = setup({ rows: partRows })
    httpClient.mockResolvedValue({
      ...bucketsResponse(['a', 'b']),
      hits: { total: { value: 1, relation: 'eq' }, hits: [{ _id: '1', _source: { id: 1 } }] }
    })

    const result = await provider.load()

    expect(result.items).toEqual([{ id: 97 }, { id: 98 }])
    expect(provider.getCurrentItems()).toEqual([{ id: 97 }, { id: 98 }])
    expect((await provider.refresh({ silent: true })).items).toEqual([{ id: 97 }, { id: 98 }])
    expect(provider.getCurrentItems()).toEqual([{ id: 97 }, { id: 98 }])
  })

  it('shows those rows in a Grid, page after page', async () => {
    const { provider, httpClient } = setup({ rows: partRows })
    const wrapper = mount(Grid as never, { props: { dataProvider: provider, columns } })
    await flushPromises()
    expect(wrapper.findAll('tbody tr.grid-row').map(row => row.text())).toEqual(['97', '98'])

    httpClient.mockResolvedValue(bucketsResponse(['c']))
    await provider.nextCompositePage()
    await flushPromises()

    expect(wrapper.findAll('tbody tr.grid-row').map(row => row.text())).toEqual(['99'])
  })

  it('aggregation() reads a plain and a filter-wrapped aggregation of a response', () => {
    const inner = { buckets: [] }

    expect(ElasticSearchDataProvider.aggregation({ aggregations: { by_part: inner } }, 'by_part')).toBe(inner)
    expect(ElasticSearchDataProvider.aggregation({ aggregations: { by_part: { doc_count: 3, by_part: inner } } }, 'by_part')).toBe(inner)
    expect(ElasticSearchDataProvider.aggregation({ aggregations: { by_part: inner } }, 'other')).toBeUndefined()
    expect(ElasticSearchDataProvider.aggregation({}, 'by_part')).toBeUndefined()
  })

  it.each([
    ['value', { value: 12.5 }],
    ['buckets', { doc_count_error_upper_bound: 0, sum_other_doc_count: 0, buckets: [{ key: 'a', doc_count: 2 }] }],
    ['doc_count', { doc_count: 7 }],
    ['after_key', { after_key: { part: 'b' }, buckets: [] }],
    ['hits', { doc_count: 3, hits: [{ _id: '1' }] }],
  ])('aggregation() of a response the provider did not load returns "%s" whole: only a filter bucket is unwrapped', (name, result) => {
    expect(ElasticSearchDataProvider.aggregation({ aggregations: { [name]: result } }, name)).toBe(result)
  })

  it('asks for no hits with pageSize 0 and reports no pages', async () => {
    const { provider, httpClient, sentBody } = setup({ pageSize: 0 })
    httpClient.mockResolvedValue({ ...bucketsResponse(['a', 'b']), hits: { total: { value: 40, relation: 'eq' }, hits: [] } })

    expect(provider.getOffsetPagination()).toEqual({ page: 1, pageSize: 0, totalItems: 0, totalPages: 0 })
    await provider.load()

    expect(sentBody().size).toBe(0)
    expect(provider.getOffsetPagination()).toEqual({ page: 1, pageSize: 0, totalItems: 40, totalPages: 0 })
  })
})

describe('ElasticSearchDataProvider: composite cursor reset', () => {
  it('drops the cursor when a filter changes after a page has loaded', async () => {
    const { provider, stateProvider, sentAfter } = setup()
    await provider.load()
    await provider.nextCompositePage()
    expect(sentAfter()).toEqual({ part: 'b' })

    stateProvider.setFilter('status', 'open')
    await provider.load()

    expect(stateProvider.getValue('after-by_part')).toBeNull()
    expect(sentAfter()).toBeUndefined()
  })

  it('getRequestBody only reads the state: the cursor is still in it until the next load drops it', async () => {
    const { provider, stateProvider } = setup()
    await provider.load()
    await provider.nextCompositePage()
    stateProvider.setFilter('status', 'open')

    const before = (provider.getRequestBody() as ElasticQuery).aggs?.by_part as { composite: { after?: AfterKey } }
    expect(before.composite.after).toEqual({ part: 'b' })
    expect(stateProvider.getValue('after-by_part')).not.toBeNull()

    await provider.load()

    const after = (provider.getRequestBody() as ElasticQuery).aggs?.by_part as { composite: { after?: AfterKey } }
    expect(after.composite.after).toBeUndefined()
  })

  it('drops the cursor when the sort changes', async () => {
    const { provider, stateProvider, sentAfter } = setup()
    await provider.load()
    await provider.nextCompositePage()

    stateProvider.setSort('part', 'desc')
    await provider.load()

    expect(stateProvider.getValue('after-by_part')).toBeNull()
    expect(sentAfter()).toBeUndefined()
  })

  it('keeps the cursor when a reload changes neither filters nor sort', async () => {
    const { provider, stateProvider, sentAfter } = setup()
    stateProvider.setFilter('status', 'open')
    await provider.load()
    await provider.nextCompositePage()

    await provider.refresh()

    expect(sentAfter()).toEqual({ part: 'b' })
  })

  it('keeps a cursor from the URL when filters get their defaults before the first page has loaded', async () => {
    const { provider, stateProvider, httpClient, sentAfter } = setup()
    stateProvider.setValue('after-by_part', '{"part":"b"}')
    let answerFirst!: (response: ElasticResponse<Doc>) => void
    httpClient.mockReturnValueOnce(new Promise<ElasticResponse<Doc>>(resolve => { answerFirst = resolve }))

    const first = provider.load()
    await nextTick()
    stateProvider.setFilter('period', '2026-01-01,2026-01-31')
    await provider.load()
    answerFirst(bucketsResponse(['a', 'b']))
    await first

    expect(sentAfter()).toEqual({ part: 'b' })
    expect(stateProvider.getValue('after-by_part')).toBe('{"part":"b"}')
  })

  it('keeps the cursor when it changes together with the filters (browser back)', async () => {
    const { provider, stateProvider, sentAfter } = setup()
    await provider.load()
    await provider.nextCompositePage()

    stateProvider.setFilter('status', 'open')
    stateProvider.setValue('after-by_part', '{"part":"k"}')
    await provider.load()

    expect(sentAfter()).toEqual({ part: 'k' })
  })

  it('drops the cursor before beforeLoad runs', async () => {
    const seen: Array<string | null> = []
    const { provider, stateProvider } = setup({
      beforeLoad: current => { seen.push(current.getStateProvider().getValue('after-by_part') as string | null) }
    })
    await provider.load()
    await provider.nextCompositePage()

    stateProvider.setFilter('status', 'open')
    await provider.load()

    expect(seen).toEqual([null, '{"part":"b"}', null])
  })

  it('leaves the state alone when a filter changes on the first page', async () => {
    const { provider, stateProvider } = setup()
    await provider.load()
    const deleteValue = vi.spyOn(stateProvider, 'deleteValue')

    stateProvider.setFilter('status', 'open')
    await provider.load()

    expect(deleteValue).not.toHaveBeenCalled()
  })

  it('keeps the cursor when only the page number changes', async () => {
    const { provider, stateProvider, sentAfter } = setup()
    await provider.load()
    await provider.nextCompositePage()

    stateProvider.setValue('page', '2')
    await provider.load()

    expect(sentAfter()).toEqual({ part: 'b' })
  })

  it('drops only the cursors, not the page or the filters', async () => {
    const { provider, stateProvider } = setup()
    await provider.load()
    await provider.nextCompositePage()

    stateProvider.setFilter('status', 'open')
    await provider.load()

    expect(stateProvider.getAllFilters()).toEqual({ status: 'open' })
  })
})

describe('ElasticSearchDataProvider: composite cursor inside a Grid', () => {
  async function mountGrid() {
    const context = setup()
    const wrapper = mount(Grid as never, { props: { dataProvider: context.provider, columns } })
    await flushPromises()
    return { ...context, wrapper }
  }

  it('loads the next page with one request', async () => {
    const { provider, httpClient, sentAfter, wrapper } = await mountGrid()
    expect(httpClient).toHaveBeenCalledOnce()

    await provider.nextCompositePage()
    await flushPromises()

    expect(httpClient).toHaveBeenCalledTimes(2)
    expect(sentAfter()).toEqual({ part: 'b' })
    expect(wrapper.emitted('loaded')).toHaveLength(2)
  })

  it('goes back to the first page with one request when a filter changes', async () => {
    const { provider, stateProvider, httpClient, sentAfter } = await mountGrid()
    await provider.nextCompositePage()
    await flushPromises()

    stateProvider.setFilter('status', 'open')
    await flushPromises()

    expect(httpClient).toHaveBeenCalledTimes(3)
    expect(sentAfter()).toBeUndefined()
    expect(stateProvider.getValue('after-by_part')).toBeNull()
  })

  it('follows a cursor that changes in the state (browser back and forward)', async () => {
    const { provider, stateProvider, httpClient, sentAfter } = await mountGrid()
    await provider.nextCompositePage()
    await flushPromises()

    stateProvider.deleteValue('after-by_part')
    await flushPromises()

    expect(httpClient).toHaveBeenCalledTimes(3)
    expect(sentAfter()).toBeUndefined()
    expect(provider.getCompositePagination()).toMatchObject({ after: null, hasPreviousPage: false })
  })
})

describe('ElasticSearchDataProvider: the composite cursor is a value of the state provider', () => {
  it('is part of getAllFilters and toQueryParams, and exclude leaves it out', async () => {
    const { provider, stateProvider } = setup()
    stateProvider.setFilter('status', 'open')
    await provider.load()

    await provider.nextCompositePage()

    expect(stateProvider.getAllFilters()).toEqual({ status: 'open', 'after-by_part': '{"part":"b"}' })
    expect(toQueryParams(stateProvider)).toEqual({ status: 'open', 'after-by_part': '{"part":"b"}' })
    expect(toQueryParams(stateProvider, { exclude: ['after-by_part'] })).toEqual({ status: 'open' })
  })

  it('counts as an active filter for ResetButton, and its reset opens the first page with one request', async () => {
    const { provider, stateProvider, httpClient, sentAfter } = setup()
    const wrapper = mount(Grid as never, {
      props: { dataProvider: provider, columns },
      slots: {
        toolbar: () => h(ResetButton, null, {
          default: ({ reset, hasActiveFilters }: { reset: () => void, hasActiveFilters: boolean }) =>
            h('button', { type: 'button', class: 'reset', 'data-active': String(hasActiveFilters), onClick: reset }, 'Reset'),
        }),
      },
    })
    await flushPromises()
    expect(wrapper.find('.reset').attributes('data-active')).toBe('false')

    await provider.nextCompositePage()
    await flushPromises()
    expect(wrapper.find('.reset').attributes('data-active')).toBe('true')

    await wrapper.find('.reset').trigger('click')
    await flushPromises()

    expect(httpClient).toHaveBeenCalledTimes(3)
    expect(sentAfter()).toBeUndefined()
    expect(stateProvider.getAllFilters()).toEqual({})
    expect(wrapper.find('.reset').attributes('data-active')).toBe('false')
  })
})
