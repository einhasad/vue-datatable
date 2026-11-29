import { describe, it, expect, vi } from 'vitest'
import { nextTick } from 'vue'
import { CallbackDataProvider } from '../src/providers/CallbackDataProvider'
import { InMemoryStateProvider } from '../src/state/InMemoryStateProvider'
import type { LoadResult } from '../src/types'

interface User {
  id: number
  name: string
}

interface Envelope {
  result: User[]
  _meta: { pagination: { totalCount: number; pageCount: number } }
}

const alice: User = { id: 1, name: 'Alice' }
const bob: User = { id: 2, name: 'Bob' }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('CallbackDataProvider: base params', () => {
  it('passes config.params to loadFn as options.params', async () => {
    const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
    const provider = new CallbackDataProvider<User>({ loadFn, params: { expand: 'roles', active: true } })

    await provider.load()

    expect(loadFn).toHaveBeenCalledWith({ sortOrder: null, params: { expand: 'roles', active: true } }, null, null)
  })

  it('leaves options.params out when there are no params', async () => {
    const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
    const provider = new CallbackDataProvider<User>({ loadFn, params: {} })

    await provider.load()

    expect(loadFn).toHaveBeenCalledWith({ sortOrder: null }, null, null)
  })

  it('setParams replaces the params of the next load and does not load by itself', async () => {
    const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
    const provider = new CallbackDataProvider<User>({ loadFn, params: { expand: 'roles' } })

    provider.setParams({ status: 'open' })
    expect(loadFn).not.toHaveBeenCalled()
    await provider.refresh()

    expect(loadFn).toHaveBeenCalledWith({ sortOrder: null, params: { status: 'open' } }, null, null)
    expect(provider.getParams()).toEqual({ status: 'open' })
  })

  it('keeps its own copy of the params', async () => {
    const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
    const configured = { expand: 'roles' }
    const provider = new CallbackDataProvider<User>({ loadFn, params: configured })

    configured.expand = 'changed outside'
    provider.getParams().expand = 'changed through the getter'
    await provider.load()

    expect(loadFn.mock.calls[0][0].params).toEqual({ expand: 'roles' })
  })

  it('passes params next to sort and filters', async () => {
    const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setFilter('status', ['open', 'held'])
    stateProvider.setSort('name', 'desc')
    const provider = new CallbackDataProvider<User>({ loadFn, stateProvider, params: { expand: 'roles' } })

    await provider.load()

    expect(loadFn.mock.calls[0][0]).toEqual({
      sortField: 'name',
      sortOrder: 'desc',
      searchParams: { status: ['open', 'held'] },
      params: { expand: 'roles' }
    })
  })

  it('passes explicit load options unchanged, without the params', async () => {
    const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
    const provider = new CallbackDataProvider<User>({ loadFn, params: { expand: 'roles' } })

    await provider.load({ sortField: 'name', sortOrder: 'asc' })

    expect(loadFn.mock.calls[0][0]).toEqual({ sortField: 'name', sortOrder: 'asc' })
  })
})

describe('CallbackDataProvider: responseAdapter', () => {
  function envelope(users: User[], totalCount: number, pageCount: number): Envelope {
    return { result: users, _meta: { pagination: { totalCount, pageCount } } }
  }

  function adapt(response: Envelope): LoadResult<User> {
    return {
      items: response.result,
      pagination: { totalItems: response._meta.pagination.totalCount, totalPages: response._meta.pagination.pageCount }
    }
  }

  it('maps the server envelope to items and pagination', async () => {
    const provider = new CallbackDataProvider<User, Envelope>({
      loadFn: () => Promise.resolve(envelope([alice, bob], 45, 3)),
      responseAdapter: adapt,
      offsetPaginationFn: () => {}
    })
    provider.setOffsetPagination({ page: 1, pageSize: 20 })

    const result = await provider.load()

    expect(result.items).toEqual([alice, bob])
    expect(provider.getCurrentItems()).toEqual([alice, bob])
    expect(provider.getOffsetPagination()).toEqual({ page: 1, pageSize: 20, totalItems: 45, totalPages: 3 })
  })

  it('infers the envelope type from loadFn and the adapter', async () => {
    const provider = new CallbackDataProvider({
      loadFn: () => Promise.resolve(envelope([alice], 1, 1)),
      responseAdapter: (response): LoadResult<User> => ({ items: response.result })
    })

    const result = await provider.load()

    expect(result.items[0].name).toBe('Alice')
  })

  it('does not adapt the response of a superseded request into the provider', async () => {
    const older = deferred<Envelope>()
    const loadFn = vi.fn<() => Promise<Envelope>>()
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(envelope([bob], 1, 1))
    const provider = new CallbackDataProvider<User, Envelope>({ loadFn, responseAdapter: adapt })

    const olderLoad = provider.load()
    await provider.load()
    older.resolve(envelope([alice], 1, 1))

    expect((await olderLoad).items).toEqual([alice])
    expect(provider.getCurrentItems()).toEqual([bob])
  })

  it('rejects the load when the adapter throws and ends loading', async () => {
    const provider = new CallbackDataProvider<User, Envelope>({
      loadFn: () => Promise.resolve(envelope([alice], 1, 1)),
      responseAdapter: () => { throw new Error('unexpected envelope') }
    })

    await expect(provider.load()).rejects.toThrow('unexpected envelope')
    expect(provider.isLoading()).toBe(false)
    expect(provider.getCurrentItems()).toEqual([])
  })
})

describe('CallbackDataProvider: a result without an items array', () => {
  it('rejects the load and names the fix when loadFn resolves to an envelope and there is no responseAdapter', async () => {
    const provider = new CallbackDataProvider<User>({
      loadFn: vi.fn().mockResolvedValue({ result: [alice], _meta: { pagination: { totalCount: 1, pageCount: 1 } } })
    })

    await expect(provider.load()).rejects.toThrow(
      'CallbackDataProvider: loadFn must resolve to { items: [...] }. Pass responseAdapter to map another response shape.'
    )
    expect(provider.getCurrentItems()).toEqual([])
    expect(provider.isLoading()).toBe(false)
    expect(provider.getError()?.message).toContain('responseAdapter')
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a bare array', [alice]],
    ['items that are not an array', { items: 'alice' }],
  ])('rejects the load when loadFn resolves to %s', async (_label, resolved) => {
    const provider = new CallbackDataProvider<User>({ loadFn: vi.fn().mockResolvedValue(resolved) })

    await expect(provider.load()).rejects.toThrow('loadFn must resolve to { items: [...] }')
  })

  it('keeps the rows and the pagination of the last good load', async () => {
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: [alice, bob], pagination: { totalItems: 45 } })
      .mockResolvedValueOnce({ rows: [alice] })
    const provider = new CallbackDataProvider<User>({ loadFn, offsetPaginationFn: () => {} })
    provider.setOffsetPagination({ page: 1, pageSize: 20 })
    await provider.load()

    await expect(provider.refresh()).rejects.toThrow('loadFn must resolve to { items: [...] }')

    expect(provider.getCurrentItems()).toEqual([alice, bob])
    expect(provider.getOffsetPagination()).toEqual({ page: 1, pageSize: 20, totalItems: 45 })
  })

  it('rejects the load and names the adapter when responseAdapter returns no items array', async () => {
    const provider = new CallbackDataProvider<User, Envelope>({
      loadFn: () => Promise.resolve({ result: [alice], _meta: { pagination: { totalCount: 1, pageCount: 1 } } }),
      responseAdapter: response => ({ rows: response.result }) as unknown as LoadResult<User>
    })

    await expect(provider.load()).rejects.toThrow('CallbackDataProvider: responseAdapter must return { items: [...] }.')
    expect(provider.getCurrentItems()).toEqual([])
  })
})

describe('CallbackDataProvider: dedupe', () => {
  it('calls loadFn for every load by default', async () => {
    const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
    const provider = new CallbackDataProvider<User>({ loadFn })

    await Promise.all([provider.load(), provider.load()])

    expect(loadFn).toHaveBeenCalledTimes(2)
  })

  describe("'tick'", () => {
    it('shares one request between identical loads of the same tick', async () => {
      const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
      const provider = new CallbackDataProvider<User>({ loadFn, dedupe: 'tick' })

      const first = provider.load()
      const second = provider.refresh()

      expect(second).toBe(first)
      expect((await second).items).toEqual([alice])
      expect(loadFn).toHaveBeenCalledOnce()
      expect(provider.isLoading()).toBe(false)
    })

    it('sends a new request for an identical load in a later tick, also while the first is in flight', async () => {
      const first = deferred<LoadResult<User>>()
      const loadFn = vi.fn<() => Promise<LoadResult<User>>>()
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce({ items: [bob] })
      const provider = new CallbackDataProvider<User>({ loadFn, dedupe: 'tick' })

      const firstLoad = provider.load()
      await nextTick()
      await provider.load()
      first.resolve({ items: [alice] })
      await firstLoad

      expect(loadFn).toHaveBeenCalledTimes(2)
      expect(provider.getCurrentItems()).toEqual([bob])
    })

    it('sends a new request when filters, sort, params or the page differ', async () => {
      const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
      const stateProvider = new InMemoryStateProvider()
      const provider = new CallbackDataProvider<User>({
        loadFn,
        stateProvider,
        dedupe: 'tick',
        offsetPaginationFn: () => {}
      })
      provider.setOffsetPagination({ page: 1, pageSize: 20 })

      const loads = [provider.load()]
      stateProvider.setFilter('name', 'ali')
      loads.push(provider.load())
      provider.setSort({ field: 'name', order: 'asc' })
      loads.push(provider.load())
      provider.setParams({ expand: 'roles' })
      loads.push(provider.load())
      provider.setOffsetPagination({ page: 2, pageSize: 20 })
      loads.push(provider.load())
      await Promise.all(loads)

      expect(loadFn).toHaveBeenCalledTimes(5)
    })

    it('does not share a request that a different load has superseded', async () => {
      const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
      const stateProvider = new InMemoryStateProvider()
      const provider = new CallbackDataProvider<User>({ loadFn, stateProvider, dedupe: 'tick' })

      const unfiltered = provider.load()
      stateProvider.setFilter('name', 'bob')
      const filtered = provider.load()
      stateProvider.clearFilter('name')
      const unfilteredAgain = provider.load()
      await Promise.all([unfiltered, filtered, unfilteredAgain])

      expect(unfilteredAgain).not.toBe(unfiltered)
      expect(loadFn).toHaveBeenCalledTimes(3)
    })
  })

  describe("'in-flight'", () => {
    it('shares the request for as long as it is in flight', async () => {
      const pending = deferred<LoadResult<User>>()
      const loadFn = vi.fn<() => Promise<LoadResult<User>>>().mockReturnValue(pending.promise)
      const provider = new CallbackDataProvider<User>({ loadFn, dedupe: 'in-flight' })

      const first = provider.load()
      await nextTick()
      const second = provider.load()
      pending.resolve({ items: [alice] })
      await second

      expect(second).toBe(first)
      expect(loadFn).toHaveBeenCalledOnce()
    })

    it('sends no new request for a refresh() while the same load is in flight', async () => {
      const pending = deferred<LoadResult<User>>()
      const loadFn = vi.fn<() => Promise<LoadResult<User>>>().mockReturnValue(pending.promise)
      const provider = new CallbackDataProvider<User>({ loadFn, dedupe: 'in-flight' })

      const first = provider.load()
      await nextTick()
      const reload = provider.refresh()
      pending.resolve({ items: [alice] })

      expect(reload).toBe(first)
      expect((await reload).items).toEqual([alice])
      expect(loadFn).toHaveBeenCalledOnce()
    })

    it('sends a new request once the first has settled', async () => {
      const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
      const provider = new CallbackDataProvider<User>({ loadFn, dedupe: 'in-flight' })

      await provider.load()
      await provider.load()

      expect(loadFn).toHaveBeenCalledTimes(2)
    })

    it('sends a new request after a shared request failed', async () => {
      const loadFn = vi.fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({ items: [alice] })
      const provider = new CallbackDataProvider<User>({ loadFn, dedupe: 'in-flight' })

      const first = provider.load()
      const second = provider.load()
      await expect(first).rejects.toThrow('offline')
      await expect(second).rejects.toThrow('offline')
      await provider.load()

      expect(loadFn).toHaveBeenCalledTimes(2)
      expect(provider.getCurrentItems()).toEqual([alice])
    })
  })

  it('loads without sharing when the params cannot be serialized', async () => {
    const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
    const circular: Record<string, unknown> = {}
    circular.self = circular
    const provider = new CallbackDataProvider<User>({ loadFn, dedupe: 'tick', params: circular })

    await Promise.all([provider.load(), provider.load()])

    expect(loadFn).toHaveBeenCalledTimes(2)
  })
})
