import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import {
  ElasticSearchDataProvider,
  type ElasticQuery,
  type ElasticResponse,
  type ElasticsearchDataProviderConfig
} from '../src/providers/ElasticSearchDataProvider'
import { InMemoryStateProvider } from '../src/state/InMemoryStateProvider'
import { Grid } from '../src/index'
import type { Column } from '../src/types'

interface Doc {
  id: number
  status: string
}

const emptyResponse: ElasticResponse<Doc> = { hits: { total: { value: 0, relation: 'eq' }, hits: [] } }
const columns: Column<Doc>[] = [{ key: 'status', label: 'Status' }]

function setup(config: Partial<ElasticsearchDataProviderConfig<Doc>> = {}) {
  const stateProvider = new InMemoryStateProvider()
  const httpClient = vi.fn().mockResolvedValue(emptyResponse)
  const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient, stateProvider, ...config })
  const sentBody = (call = httpClient.mock.calls.length - 1): ElasticQuery => httpClient.mock.calls[call][1] as ElasticQuery
  return { provider, stateProvider, httpClient, sentBody }
}

const statusTerm = (value: unknown) => ({ term: { status: value } })

describe('ElasticSearchDataProvider: filter clauses', () => {
  it('maps a filter of the state provider to a post_filter clause', async () => {
    const { provider, stateProvider, sentBody } = setup({ clauses: { status: statusTerm } })
    stateProvider.setFilter('status', 'open')

    await provider.load()

    expect(sentBody().post_filter).toEqual({ bool: { must: [{ term: { status: 'open' } }] } })
    expect(sentBody().query).toEqual({ match_all: {} })
  })

  it('does not call the clause of an empty filter and sends no post_filter', async () => {
    const clause = vi.fn(statusTerm)
    const { provider, sentBody } = setup({ clauses: { status: clause } })

    await provider.load()

    expect(clause).not.toHaveBeenCalled()
    expect(sentBody()).not.toHaveProperty('post_filter')
  })

  it('leaves filters without a clause out of the request', async () => {
    const { provider, stateProvider, sentBody } = setup({ clauses: { status: statusTerm } })
    stateProvider.setFilter('owner', '7')

    await provider.load()

    expect(sentBody()).not.toHaveProperty('post_filter')
  })

  it('reads the filter again on every load', async () => {
    const { provider, stateProvider, sentBody } = setup({ clauses: { status: statusTerm } })
    stateProvider.setFilter('status', 'open')
    await provider.load()

    stateProvider.setFilter('status', 'closed')
    await provider.load()
    expect(sentBody().post_filter).toEqual({ bool: { must: [{ term: { status: 'closed' } }] } })

    stateProvider.clearFilter('status')
    await provider.load()
    expect(sentBody()).not.toHaveProperty('post_filter')
  })

  it('skips a clause that returns null or undefined', async () => {
    const { provider, stateProvider, sentBody } = setup({
      clauses: {
        created: value => (String(value).includes(',') ? { range: { created: {} } } : null),
        status: () => undefined
      }
    })
    stateProvider.setFilter('created', '2026-01-01')
    stateProvider.setFilter('status', 'open')

    await provider.load()

    expect(sentBody()).not.toHaveProperty('post_filter')
  })

  it('passes a multi-value filter as an array', async () => {
    const clause = vi.fn((value: unknown) => ({ terms: { status: value } }))
    const { provider, stateProvider, sentBody } = setup({ clauses: { status: clause } })
    stateProvider.setFilter('status', ['open', 'held'])

    await provider.load()

    expect(clause).toHaveBeenCalledWith(['open', 'held'])
    expect(sentBody().post_filter).toEqual({ bool: { must: [{ terms: { status: ['open', 'held'] } }] } })
  })

  it('registerClause adds a clause and unregisterClause removes it', async () => {
    const { provider, stateProvider, sentBody } = setup()
    stateProvider.setFilter('status', 'open')

    provider.registerClause('status', statusTerm)
    await provider.load()
    expect(sentBody().post_filter).toEqual({ bool: { must: [{ term: { status: 'open' } }] } })

    provider.unregisterClause('status')
    await provider.load()
    expect(sentBody()).not.toHaveProperty('post_filter')
  })

  it('registerClause replaces a clause of the same name', async () => {
    const { provider, stateProvider, sentBody } = setup({ clauses: { status: statusTerm } })
    stateProvider.setFilter('status', 'open')

    provider.registerClause('status', value => ({ match: { status: value } }))
    await provider.load()

    expect(sentBody().post_filter).toEqual({ bool: { must: [{ match: { status: 'open' } }] } })
  })

  it('keeps the clauses in the order they were registered', async () => {
    const { provider, stateProvider, sentBody } = setup({ clauses: { status: statusTerm } })
    provider.registerClause('owner', value => ({ term: { owner: value } }))
    stateProvider.setFilter('owner', '7')
    stateProvider.setFilter('status', 'open')

    await provider.load()

    expect(sentBody().post_filter).toEqual({
      bool: { must: [{ term: { status: 'open' } }, { term: { owner: '7' } }] }
    })
  })

  it('termClause builds term for one value and terms for several', async () => {
    const { provider, stateProvider, sentBody } = setup({
      clauses: { status: ElasticSearchDataProvider.termClause('status.keyword') }
    })

    stateProvider.setFilter('status', 'open')
    await provider.load()
    expect(sentBody().post_filter).toEqual({ bool: { must: [{ term: { 'status.keyword': 'open' } }] } })

    stateProvider.setFilter('status', ['open', 'held'])
    await provider.load()
    expect(sentBody().post_filter).toEqual({ bool: { must: [{ terms: { 'status.keyword': ['open', 'held'] } }] } })
  })
})

describe('ElasticSearchDataProvider: alwaysFilters', () => {
  it('adds them to every request, before the filter clauses', async () => {
    const { provider, stateProvider, sentBody } = setup({
      alwaysFilters: [{ term: { deleted: false } }],
      clauses: { status: statusTerm }
    })

    await provider.load()
    expect(sentBody().post_filter).toEqual({ bool: { must: [{ term: { deleted: false } }] } })

    stateProvider.setFilter('status', 'open')
    await provider.load()
    expect(sentBody().post_filter).toEqual({
      bool: { must: [{ term: { deleted: false } }, { term: { status: 'open' } }] }
    })
  })

  it('keeps a post filter set with setPostFilter next to them', async () => {
    const { provider, sentBody } = setup({ alwaysFilters: [{ term: { deleted: false } }] })
    provider.setPostFilter({ term: { tenant: 'acme' } })

    await provider.load()

    expect(sentBody().post_filter).toEqual({
      bool: { must: [{ term: { tenant: 'acme' } }, { term: { deleted: false } }] }
    })
    expect(provider.getPostFilter()).toEqual({ term: { tenant: 'acme' } })
  })

  it('sends a post filter set with setPostFilter unchanged when there are no clauses', async () => {
    const { provider, sentBody } = setup()
    provider.setPostFilter({ term: { tenant: 'acme' } })

    await provider.load()

    expect(sentBody().post_filter).toEqual({ term: { tenant: 'acme' } })
  })

  it('wraps aggregations in the post filter the request sends', async () => {
    const { provider, stateProvider, sentBody } = setup({
      alwaysFilters: [{ term: { deleted: false } }],
      clauses: { status: statusTerm },
      aggregations: { byOwner: { terms: { field: 'owner' } }, all: { global: {} } }
    })
    stateProvider.setFilter('status', 'open')

    await provider.load()

    const postFilter = { bool: { must: [{ term: { deleted: false } }, { term: { status: 'open' } }] } }
    expect(sentBody().aggs).toEqual({
      byOwner: { filter: postFilter, aggs: { byOwner: { terms: { field: 'owner' } } } },
      all: { global: {} }
    })
  })
})

describe("ElasticSearchDataProvider: filtersIn 'query'", () => {
  it('puts the clauses into bool.filter of the query and sends no post_filter', async () => {
    const { provider, stateProvider, sentBody } = setup({
      filtersIn: 'query',
      alwaysFilters: [{ term: { deleted: false } }],
      clauses: { status: statusTerm }
    })
    stateProvider.setFilter('status', 'open')

    await provider.load()

    expect(sentBody().query).toEqual({
      bool: { filter: [{ term: { deleted: false } }, { term: { status: 'open' } }] }
    })
    expect(sentBody()).not.toHaveProperty('post_filter')
  })

  it('keeps the query set with defaultQuery or setElasticQuery in bool.must', async () => {
    const { provider, stateProvider, sentBody } = setup({
      filtersIn: 'query',
      defaultQuery: { match: { title: 'lamp' } },
      clauses: { status: statusTerm }
    })
    stateProvider.setFilter('status', 'open')

    await provider.load()

    expect(sentBody().query).toEqual({
      bool: { must: [{ match: { title: 'lamp' } }], filter: [{ term: { status: 'open' } }] }
    })
    expect(provider.getElasticQuery()).toEqual({ match: { title: 'lamp' } })
  })

  it('sends the plain query when no clause applies', async () => {
    const { provider, sentBody } = setup({ filtersIn: 'query', clauses: { status: statusTerm } })

    await provider.load()

    expect(sentBody().query).toEqual({ match_all: {} })
  })

  it('does not wrap aggregations, the query already filters them', async () => {
    const { provider, stateProvider, sentBody } = setup({
      filtersIn: 'query',
      clauses: { status: statusTerm },
      aggregations: { byOwner: { terms: { field: 'owner' } } }
    })
    stateProvider.setFilter('status', 'open')

    await provider.load()

    expect(sentBody().aggs).toEqual({ byOwner: { terms: { field: 'owner' } } })
  })

  it('still sends a post filter set with setPostFilter', async () => {
    const { provider, stateProvider, sentBody } = setup({ filtersIn: 'query', clauses: { status: statusTerm } })
    provider.setPostFilter({ term: { tenant: 'acme' } })
    stateProvider.setFilter('status', 'open')

    await provider.load()

    expect(sentBody().post_filter).toEqual({ term: { tenant: 'acme' } })
    expect(sentBody().query).toEqual({ bool: { filter: [{ term: { status: 'open' } }] } })
  })
})

describe('ElasticSearchDataProvider: getRequestBody', () => {
  it('contains the clauses a load would send', () => {
    const { provider, stateProvider } = setup({
      alwaysFilters: [{ term: { deleted: false } }],
      clauses: { status: statusTerm }
    })
    stateProvider.setFilter('status', 'open')

    expect((provider.getRequestBody() as ElasticQuery).post_filter).toEqual({
      bool: { must: [{ term: { deleted: false } }, { term: { status: 'open' } }] }
    })
  })
})

describe('ElasticSearchDataProvider: beforeLoad', () => {
  it('runs before every load with the provider, so the request uses what it sets', async () => {
    const beforeLoad = vi.fn((provider: ElasticSearchDataProvider<Doc>) => {
      const status = provider.getStateProvider().getFilter('status')
      provider.setAggregations({ byOwner: { terms: { field: 'owner' }, meta: { status } } })
    })
    const { provider, stateProvider, sentBody } = setup({ beforeLoad })
    stateProvider.setFilter('status', 'open')

    await provider.load()
    expect(sentBody().aggs).toEqual({ byOwner: { terms: { field: 'owner' }, meta: { status: 'open' } } })

    stateProvider.setFilter('status', 'closed')
    await provider.refresh()

    expect(beforeLoad).toHaveBeenCalledTimes(2)
    expect(beforeLoad).toHaveBeenLastCalledWith(provider)
    expect(sentBody().aggs).toEqual({ byOwner: { terms: { field: 'owner' }, meta: { status: 'closed' } } })
  })

  it('runs for a silent refresh', async () => {
    const beforeLoad = vi.fn()
    const { provider } = setup({ beforeLoad })

    await provider.refresh({ silent: true })

    expect(beforeLoad).toHaveBeenCalledOnce()
  })

  it('does not run for getRequestBody', () => {
    const beforeLoad = vi.fn()
    const { provider } = setup({ beforeLoad })

    provider.getRequestBody()

    expect(beforeLoad).not.toHaveBeenCalled()
  })

  it('rejects the load when it throws and sends no request', async () => {
    const { provider, httpClient } = setup({ beforeLoad: () => { throw new Error('bad aggregation') } })

    await expect(provider.load()).rejects.toThrow('bad aggregation')

    expect(httpClient).not.toHaveBeenCalled()
    expect(provider.isLoading()).toBe(false)
    expect(provider.getError()?.message).toBe('bad aggregation')
  })
})

describe('ElasticSearchDataProvider: clauses inside a Grid', () => {
  it('sends one request with the clause and goes back to the first page when a filter changes', async () => {
    const { provider, stateProvider, httpClient, sentBody } = setup({ pageSize: 10, clauses: { status: statusTerm } })
    httpClient.mockResolvedValue({ hits: { total: { value: 35, relation: 'eq' }, hits: [] } })
    provider.setOffsetPagination({ page: 3, pageSize: 10 })
    mount(Grid as never, { props: { dataProvider: provider, columns } })
    await flushPromises()
    expect(sentBody().from).toBe(20)

    stateProvider.setFilter('status', 'open')
    await flushPromises()

    expect(httpClient).toHaveBeenCalledTimes(2)
    expect(sentBody().from).toBe(0)
    expect(sentBody().post_filter).toEqual({ bool: { must: [{ term: { status: 'open' } }] } })
  })
})
