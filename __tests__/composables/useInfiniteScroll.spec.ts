import { describe, it, expect, vi } from 'vitest'
import { h, nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { useInfiniteScroll } from '../../src/composables/useInfiniteScroll'
import { ArrayDataProvider } from '../../src/providers/ArrayDataProvider'
import { CallbackDataProvider } from '../../src/providers/CallbackDataProvider'
import { InMemoryStateProvider } from '../../src/state/InMemoryStateProvider'
import { Grid } from '../../src/index'
import type { Column, KeysetPaginationState, LoadResult, OffsetPaginationState } from '../../src/types'

interface Row {
  id: number
  name: string
}

function makeRows(count: number): Row[] {
  return Array.from({ length: count }, (_, index) => ({ id: index + 1, name: `Row ${index + 1}` }))
}

function ids(rows: Row[]): number[] {
  return rows.map(row => row.id)
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index)
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function offsetServer(total: number, options: { withTotals?: boolean } = {}) {
  const all = makeRows(total)
  const loadFn = vi.fn((_options: unknown, _keyset: unknown, offset: OffsetPaginationState | null): Promise<LoadResult<Row>> => {
    const page = offset?.page ?? 1
    const pageSize = offset?.pageSize ?? total
    const items = all.slice((page - 1) * pageSize, page * pageSize)
    return Promise.resolve(options.withTotals === false ? { items } : { items, pagination: { totalItems: total } })
  })
  const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
  return { provider, loadFn }
}

function keysetServer(total: number) {
  const all = makeRows(total)
  const loadFn = vi.fn((_options: unknown, keyset: KeysetPaginationState | null): Promise<LoadResult<Row>> => {
    const after = (keyset?.cursor?.[0] as number | undefined) ?? 0
    const pageSize = keyset?.pageSize ?? total
    const items = all.filter(row => row.id > after).slice(0, pageSize)
    const last = items[items.length - 1]
    return Promise.resolve({
      items,
      keyset: { cursor: last ? [last.id] : keyset?.cursor ?? null, hasNextPage: last !== undefined && last.id < total }
    })
  })
  const provider = new CallbackDataProvider<Row>({ loadFn, keysetPaginationFn: () => {} })
  return { provider, loadFn }
}

const columns: Column<Row>[] = [{ key: 'id', label: 'ID', sort: 'id' }, { key: 'name', label: 'Name' }]

describe('useInfiniteScroll: offset mode', () => {
  it('loads the first page on reload', async () => {
    const { provider, loadFn } = offsetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })

    expect(scroll.items.value).toEqual([])
    await scroll.reload()

    expect(ids(scroll.items.value)).toEqual(range(1, 10))
    expect(loadFn.mock.calls[0][2]).toMatchObject({ page: 1, pageSize: 10 })
    expect(scroll.hasMore.value).toBe(true)
    expect(scroll.hasEarlier.value).toBe(false)
  })

  it('appends the next page on loadMore and keeps what was loaded', async () => {
    const { provider, loadFn } = offsetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(1, 20))
    expect(loadFn.mock.calls[1][2]).toMatchObject({ page: 2, pageSize: 10 })
    expect(scroll.hasMore.value).toBe(true)
  })

  it('reports loadingMore, not loading, while the next page is on its way', async () => {
    const all = makeRows(20)
    const second = deferred<LoadResult<Row>>()
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 20 } })
      .mockReturnValueOnce(second.promise)
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    const more = scroll.loadMore()
    expect(scroll.loadingMore.value).toBe(true)
    expect(scroll.loading.value).toBe(false)
    expect(scroll.dataProvider.isLoading()).toBe(false)
    expect(ids(scroll.items.value)).toEqual(range(1, 10))

    second.resolve({ items: all.slice(10), pagination: { totalItems: 20 } })
    await more

    expect(scroll.loadingMore.value).toBe(false)
    expect(ids(scroll.items.value)).toEqual(range(1, 20))
  })

  it('reports loading while the first page is on its way', async () => {
    const first = deferred<LoadResult<Row>>()
    const provider = new CallbackDataProvider<Row>({ loadFn: () => first.promise, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })

    const reloaded = scroll.reload()
    expect(scroll.loading.value).toBe(true)
    expect(scroll.dataProvider.isLoading()).toBe(true)
    expect(scroll.loadingMore.value).toBe(false)

    first.resolve({ items: makeRows(3) })
    await reloaded

    expect(scroll.loading.value).toBe(false)
  })

  it('stops at the last page the totals announce and sends no further request', async () => {
    const { provider, loadFn } = offsetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()
    await scroll.loadMore()
    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(1, 25))
    expect(scroll.hasMore.value).toBe(false)

    await scroll.loadMore()

    expect(loadFn).toHaveBeenCalledTimes(3)
  })

  it('without totals stops when a page comes back short', async () => {
    const { provider } = offsetServer(15, { withTotals: false })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })

    await scroll.reload()
    expect(scroll.hasMore.value).toBe(true)
    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(1, 15))
    expect(scroll.hasMore.value).toBe(false)
  })

  it('starts over from page one on reload', async () => {
    const { provider, loadFn } = offsetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()
    await scroll.loadMore()

    await scroll.reload()

    expect(ids(scroll.items.value)).toEqual(range(1, 10))
    expect(loadFn.mock.calls[2][2]).toMatchObject({ page: 1 })
    expect(scroll.hasMore.value).toBe(true)
  })

  it('ignores loadMore while a load is running', async () => {
    const { provider, loadFn } = offsetServer(50)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })

    const reloaded = scroll.reload()
    await scroll.loadMore()
    await reloaded
    expect(loadFn).toHaveBeenCalledTimes(1)

    await Promise.all([scroll.loadMore(), scroll.loadMore()])

    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(ids(scroll.items.value)).toEqual(range(1, 20))
  })

  it('drops a next page that arrives after a reload has started', async () => {
    const all = makeRows(30)
    const latePage = deferred<LoadResult<Row>>()
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockReturnValueOnce(latePage.promise)
      .mockResolvedValueOnce({ items: all.slice(20, 30), pagination: { totalItems: 30 } })
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    const more = scroll.loadMore()
    await scroll.reload()
    expect(scroll.loadingMore.value).toBe(false)
    latePage.resolve({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
    await more

    expect(ids(scroll.items.value)).toEqual(range(21, 30))
    expect(scroll.loadingMore.value).toBe(false)
  })

  it('pages an ArrayDataProvider', async () => {
    const provider = new ArrayDataProvider<Row>({ items: makeRows(12) })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 5 })

    await scroll.reload()
    await scroll.loadMore()
    expect(ids(scroll.items.value)).toEqual(range(1, 10))
    expect(scroll.hasMore.value).toBe(true)

    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(1, 12))
    expect(scroll.hasMore.value).toBe(false)
  })
})

describe('useInfiniteScroll: bufferSize', () => {
  it('keeps at most bufferSize rows and drops the oldest from the top', async () => {
    const { provider } = offsetServer(100)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 20 })
    await scroll.reload()
    await scroll.loadMore()
    expect(scroll.hasEarlier.value).toBe(false)
    expect(scroll.skipped.value).toBe(0)

    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(11, 30))
    expect(scroll.hasEarlier.value).toBe(true)
    expect(scroll.skipped.value).toBe(10)
  })

  it('loadEarlier slides the window back without a request', async () => {
    const { provider, loadFn } = offsetServer(100)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 20 })
    await scroll.reload()
    await scroll.loadMore()
    await scroll.loadMore()
    await scroll.loadMore()
    expect(ids(scroll.items.value)).toEqual(range(21, 40))

    await scroll.loadEarlier()

    expect(ids(scroll.items.value)).toEqual(range(11, 30))
    expect(scroll.hasMore.value).toBe(true)
    expect(loadFn).toHaveBeenCalledTimes(4)

    await scroll.loadEarlier()
    await scroll.loadEarlier()

    expect(ids(scroll.items.value)).toEqual(range(1, 20))
    expect(scroll.hasEarlier.value).toBe(false)
    expect(loadFn).toHaveBeenCalledTimes(4)
  })

  it('loadMore slides forward over rows it already has before it asks for a new page', async () => {
    const { provider, loadFn } = offsetServer(100)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 20 })
    await scroll.reload()
    await scroll.loadMore()
    await scroll.loadMore()
    await scroll.loadEarlier()
    expect(ids(scroll.items.value)).toEqual(range(1, 20))

    await scroll.loadMore()
    expect(ids(scroll.items.value)).toEqual(range(11, 30))
    expect(loadFn).toHaveBeenCalledTimes(3)

    await scroll.loadMore()
    expect(ids(scroll.items.value)).toEqual(range(21, 40))
    expect(loadFn).toHaveBeenCalledTimes(4)
  })

  it('still reports hasMore on the last server page while rows are below the window', async () => {
    const { provider } = offsetServer(30)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 20 })
    await scroll.reload()
    await scroll.loadMore()
    await scroll.loadMore()
    expect(scroll.hasMore.value).toBe(false)

    await scroll.loadEarlier()

    expect(scroll.hasMore.value).toBe(true)
  })

  it('never keeps fewer rows than one page', async () => {
    const { provider } = offsetServer(100)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 3 })
    await scroll.reload()
    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(11, 20))
  })

  it('reload goes back to the top of the list', async () => {
    const { provider } = offsetServer(100)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 20 })
    await scroll.reload()
    await scroll.loadMore()
    await scroll.loadMore()

    await scroll.reload()

    expect(ids(scroll.items.value)).toEqual(range(1, 10))
    expect(scroll.hasEarlier.value).toBe(false)
    expect(scroll.skipped.value).toBe(0)
  })
})

describe('useInfiniteScroll: keyset mode', () => {
  it('asks for the first page with a null cursor and for the next with the returned cursor', async () => {
    const { provider, loadFn } = keysetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10 })

    await scroll.reload()
    await scroll.loadMore()

    expect(loadFn.mock.calls[0][1]).toMatchObject({ cursor: null, pageSize: 10 })
    expect(loadFn.mock.calls[1][1]).toMatchObject({ cursor: [10], pageSize: 10 })
    expect(ids(scroll.items.value)).toEqual(range(1, 20))
    expect(scroll.hasMore.value).toBe(true)
  })

  it('stops when the provider reports no next page', async () => {
    const { provider, loadFn } = keysetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10 })
    await scroll.reload()
    await scroll.loadMore()
    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(1, 25))
    expect(scroll.hasMore.value).toBe(false)

    await scroll.loadMore()
    expect(loadFn).toHaveBeenCalledTimes(3)
  })

  it('reads the next cursor from the provider when loadFn stores it with setKeysetPagination', async () => {
    const all = makeRows(25)
    const provider: CallbackDataProvider<Row> = new CallbackDataProvider<Row>({
      loadFn: (_options, keyset) => {
        const after = (keyset?.cursor?.[0] as number | undefined) ?? 0
        const items = all.filter(row => row.id > after).slice(0, 10)
        const last = items[items.length - 1]
        provider.setKeysetPagination({ cursor: [last.id], pageSize: 10, hasNextPage: last.id < 25 })
        return Promise.resolve({ items })
      },
      keysetPaginationFn: () => {}
    })
    const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10 })

    await scroll.reload()
    await scroll.loadMore()
    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(1, 25))
    expect(scroll.hasMore.value).toBe(false)
  })

  it('starts over with a null cursor on reload', async () => {
    const { provider, loadFn } = keysetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10 })
    await scroll.reload()
    await scroll.loadMore()

    await scroll.reload()

    expect(loadFn.mock.calls[2][1]).toMatchObject({ cursor: null })
    expect(ids(scroll.items.value)).toEqual(range(1, 10))
  })

  it('does not continue from the cursor of a page that a reload has replaced', async () => {
    const all = makeRows(40)
    const latePage = deferred<LoadResult<Row>>()
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), keyset: { cursor: [10], hasNextPage: true } })
      .mockReturnValueOnce(latePage.promise)
      .mockResolvedValueOnce({ items: all.slice(20, 30), keyset: { cursor: [30], hasNextPage: true } })
      .mockResolvedValueOnce({ items: all.slice(30, 40), keyset: { cursor: [40], hasNextPage: false } })
    const provider = new CallbackDataProvider<Row>({ loadFn, keysetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10 })
    await scroll.reload()

    const more = scroll.loadMore()
    await scroll.reload()
    provider.setKeysetPagination({ cursor: ['stale'], pageSize: 10, hasNextPage: true })
    latePage.resolve({ items: all.slice(10, 20), keyset: { cursor: [20], hasNextPage: true } })
    await more
    await scroll.loadMore()

    expect(loadFn.mock.calls[3][1]).toMatchObject({ cursor: [30] })
    expect(ids(scroll.items.value)).toEqual(range(21, 40))
  })
})

describe('useInfiniteScroll: failures', () => {
  it('keeps the rows when the next page fails and ignores loadMore until retry', async () => {
    const all = makeRows(30)
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockRejectedValueOnce(new Error('page 2 failed'))
      .mockResolvedValueOnce({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    await scroll.loadMore()

    expect(scroll.error.value?.message).toBe('page 2 failed')
    expect(scroll.dataProvider.getError?.()?.message).toBe('page 2 failed')
    expect(ids(scroll.items.value)).toEqual(range(1, 10))
    expect(scroll.hasMore.value).toBe(true)
    expect(scroll.loadingMore.value).toBe(false)

    await scroll.loadMore()
    expect(loadFn).toHaveBeenCalledTimes(2)

    await scroll.retry()

    expect(loadFn.mock.calls[2][2]).toMatchObject({ page: 2 })
    expect(ids(scroll.items.value)).toEqual(range(1, 20))
    expect(scroll.error.value).toBeNull()
  })

  it('retry reloads when the first page failed', async () => {
    const loadFn = vi.fn()
      .mockRejectedValueOnce('offline')
      .mockResolvedValueOnce({ items: makeRows(3) })
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })

    await scroll.reload()
    expect(scroll.error.value?.message).toBe('offline')
    expect(scroll.loading.value).toBe(false)

    await scroll.retry()

    expect(ids(scroll.items.value)).toEqual([1, 2, 3])
    expect(scroll.error.value).toBeNull()
  })

  it('retry does nothing when nothing failed', async () => {
    const { provider, loadFn } = offsetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    await scroll.retry()

    expect(loadFn).toHaveBeenCalledTimes(1)
  })

  it('a reload clears the failure of a next page', async () => {
    const all = makeRows(30)
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockRejectedValueOnce(new Error('page 2 failed'))
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockResolvedValueOnce({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()
    await scroll.loadMore()

    await scroll.reload()
    expect(scroll.error.value).toBeNull()
    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(1, 20))
  })

  it('the provider-level load and loadMore reject, for the Grid to report', async () => {
    const all = makeRows(30)
    const loadFn = vi.fn()
      .mockRejectedValueOnce(new Error('first failed'))
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockRejectedValueOnce(new Error('more failed'))
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })

    await expect(scroll.dataProvider.refresh()).rejects.toThrow('first failed')
    await scroll.dataProvider.refresh()
    await expect(scroll.dataProvider.loadMore?.()).rejects.toThrow('more failed')
  })

  it('the provider-level retry repeats the failed page, rejects while it keeps failing and keeps the rows', async () => {
    const all = makeRows(30)
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockRejectedValueOnce(new Error('page 2 failed'))
      .mockRejectedValueOnce(new Error('page 2 failed again'))
      .mockResolvedValueOnce({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()
    await scroll.loadMore()

    await expect(scroll.dataProvider.retry?.()).rejects.toThrow('page 2 failed again')
    expect(ids(scroll.items.value)).toEqual(range(1, 10))
    expect(scroll.error.value?.message).toBe('page 2 failed again')

    await scroll.dataProvider.retry?.()

    expect(loadFn.mock.calls.map(call => (call[2] as OffsetPaginationState).page)).toEqual([1, 2, 2, 2])
    expect(ids(scroll.items.value)).toEqual(range(1, 20))
    expect(scroll.error.value).toBeNull()
  })

  it('the provider-level retry starts over when the first page failed', async () => {
    const loadFn = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('still offline'))
      .mockResolvedValueOnce({ items: makeRows(3) })
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    await expect(scroll.dataProvider.retry?.()).rejects.toThrow('still offline')
    await scroll.dataProvider.retry?.()

    expect(ids(scroll.items.value)).toEqual([1, 2, 3])
    expect(scroll.error.value).toBeNull()
  })

  it('the provider-level retry resolves without a request when nothing failed', async () => {
    const { provider, loadFn } = offsetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    await scroll.dataProvider.retry?.()

    expect(loadFn).toHaveBeenCalledTimes(1)
  })
})

describe('useInfiniteScroll: the provider it returns', () => {
  it('shares sort and state with the source provider', () => {
    const stateProvider = new InMemoryStateProvider()
    const provider = new CallbackDataProvider<Row>({ loadFn: () => Promise.resolve({ items: [] }), stateProvider, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })

    scroll.dataProvider.setSort({ field: 'name', order: 'desc' })

    expect(provider.getSort()).toEqual({ field: 'name', order: 'desc' })
    expect(scroll.dataProvider.getSort()).toEqual({ field: 'name', order: 'desc' })
    expect(scroll.dataProvider.getStateProvider()).toBe(stateProvider)
  })

  it('reports keyset pagination with hasNextPage and no numbered pages', async () => {
    const { provider } = offsetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    expect(scroll.dataProvider.getOffsetPagination()).toBeNull()
    expect(scroll.dataProvider.getKeysetPagination()).toEqual({ cursor: null, pageSize: 10, hasNextPage: true })
  })

  it('rejects page and cursor changes from outside', () => {
    const { provider } = offsetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })

    expect(() => scroll.dataProvider.setOffsetPagination({ page: 2, pageSize: 10 })).toThrow('useInfiniteScroll')
    expect(() => scroll.dataProvider.setKeysetPagination({ cursor: [1], pageSize: 10, hasNextPage: true })).toThrow('useInfiniteScroll')
  })

  it('load and refresh start over, getCurrentItems returns the accumulated rows', async () => {
    const { provider } = offsetServer(25)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.dataProvider.load()
    await scroll.loadMore()
    expect(ids(scroll.dataProvider.getCurrentItems())).toEqual(range(1, 20))

    const result = await scroll.dataProvider.refresh()

    expect(ids(result.items)).toEqual(range(1, 10))
    expect(ids(scroll.dataProvider.getCurrentItems())).toEqual(range(1, 10))
  })

  it('setRows replaces the rows on screen and keeps the rows outside the window', async () => {
    const { provider } = offsetServer(100)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 20 })
    await scroll.reload()
    await scroll.loadMore()
    await scroll.loadMore()

    scroll.dataProvider.setRows(scroll.items.value.map(row => ({ ...row, name: `${row.name} (edited)` })))

    expect(scroll.items.value[0]).toEqual({ id: 11, name: 'Row 11 (edited)' })
    await scroll.loadEarlier()
    expect(scroll.items.value[0]).toEqual({ id: 1, name: 'Row 1' })
    expect(scroll.items.value[10]).toEqual({ id: 11, name: 'Row 11 (edited)' })
  })

  it('refreshes silently: first page again, no loading, earlier pages dropped', async () => {
    const all = makeRows(30)
    const silent = deferred<LoadResult<Row>>()
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockResolvedValueOnce({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
      .mockReturnValueOnce(silent.promise)
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()
    await scroll.loadMore()

    const refreshed = scroll.dataProvider.refresh({ silent: true })
    expect(scroll.loading.value).toBe(false)
    expect(scroll.loadingMore.value).toBe(false)
    expect(ids(scroll.items.value)).toEqual(range(1, 20))

    silent.resolve({ items: [{ id: 99, name: 'New' }, ...all.slice(0, 9)], pagination: { totalItems: 31 } })
    await refreshed

    expect(loadFn.mock.calls[2][2]).toMatchObject({ page: 1 })
    expect(ids(scroll.items.value)).toEqual([99, ...range(1, 9)])
  })

  it('a failed silent refresh keeps the rows and records no error', async () => {
    const all = makeRows(30)
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    await expect(scroll.dataProvider.refresh({ silent: true })).rejects.toThrow('offline')

    expect(ids(scroll.items.value)).toEqual(range(1, 10))
    expect(scroll.error.value).toBeNull()

    await scroll.loadMore()
    expect(loadFn.mock.calls[2][2]).toMatchObject({ page: 2 })
    expect(ids(scroll.items.value)).toEqual(range(1, 20))
  })

  it('a silent refresh does nothing while a page is loading', async () => {
    const all = makeRows(30)
    const second = deferred<LoadResult<Row>>()
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockReturnValueOnce(second.promise)
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()

    const more = scroll.loadMore()
    const refreshed = await scroll.dataProvider.refresh({ silent: true })
    second.resolve({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
    await more

    expect(ids(refreshed.items)).toEqual(range(1, 10))
    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(ids(scroll.items.value)).toEqual(range(1, 20))
  })

  describe('a next page asked for while a silent refresh is out', () => {
    function pagedServer() {
      const all = makeRows(50)
      const page = (number: number): LoadResult<Row> =>
        ({ items: all.slice((number - 1) * 10, number * 10), pagination: { totalItems: 50 } })
      const silent = deferred<LoadResult<Row>>()
      const fourth = deferred<LoadResult<Row>>()
      const loadFn = vi.fn()
        .mockResolvedValueOnce(page(1))
        .mockResolvedValueOnce(page(2))
        .mockResolvedValueOnce(page(3))
        .mockReturnValueOnce(silent.promise)
        .mockReturnValueOnce(fourth.promise)
        .mockResolvedValueOnce(page(5))
      const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
      const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
      const freshFirstPage: LoadResult<Row> = { items: [{ id: 99, name: 'New' }, ...all.slice(0, 9)], pagination: { totalItems: 51 } }
      return { scroll, loadFn, silent, fourth, page, freshFirstPage }
    }

    it('keeps the loaded pages and appends the next one when the silent response arrives first', async () => {
      const { scroll, loadFn, silent, fourth, page, freshFirstPage } = pagedServer()
      await scroll.reload()
      await scroll.loadMore()
      await scroll.loadMore()

      const refreshed = scroll.dataProvider.refresh({ silent: true })
      const more = scroll.loadMore()
      expect(loadFn.mock.calls[3][2]).toMatchObject({ page: 1 })
      expect(loadFn.mock.calls[4][2]).toMatchObject({ page: 4 })
      expect(scroll.loadingMore.value).toBe(true)

      silent.resolve(freshFirstPage)
      expect(ids((await refreshed).items)).toEqual([99, ...range(1, 9)])
      expect(ids(scroll.items.value)).toEqual(range(1, 30))
      expect(scroll.loadingMore.value).toBe(true)

      fourth.resolve(page(4))
      await more
      expect(ids(scroll.items.value)).toEqual(range(1, 40))
      expect(scroll.loadingMore.value).toBe(false)

      await scroll.loadMore()
      expect(loadFn.mock.calls[5][2]).toMatchObject({ page: 5 })
      expect(ids(scroll.items.value)).toEqual(range(1, 50))
    })

    it('keeps the loaded pages when the silent response arrives after the next page', async () => {
      const { scroll, silent, fourth, page, freshFirstPage } = pagedServer()
      await scroll.reload()
      await scroll.loadMore()
      await scroll.loadMore()

      const refreshed = scroll.dataProvider.refresh({ silent: true })
      const more = scroll.loadMore()
      fourth.resolve(page(4))
      await more
      silent.resolve(freshFirstPage)
      await refreshed

      expect(ids(scroll.items.value)).toEqual(range(1, 40))
      expect(scroll.hasMore.value).toBe(true)
    })

    it('continues from the cursor of the loaded pages in keyset mode', async () => {
      const all = makeRows(50)
      const pageAfter = (id: number): LoadResult<Row> =>
        ({ items: all.slice(id, id + 10), keyset: { cursor: [id + 10], hasNextPage: id + 10 < 50 } })
      const silent = deferred<LoadResult<Row>>()
      const fourth = deferred<LoadResult<Row>>()
      const loadFn = vi.fn()
        .mockResolvedValueOnce(pageAfter(0))
        .mockResolvedValueOnce(pageAfter(10))
        .mockResolvedValueOnce(pageAfter(20))
        .mockReturnValueOnce(silent.promise)
        .mockReturnValueOnce(fourth.promise)
        .mockResolvedValueOnce(pageAfter(40))
      const provider = new CallbackDataProvider<Row>({ loadFn, keysetPaginationFn: () => {} })
      const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10 })
      await scroll.reload()
      await scroll.loadMore()
      await scroll.loadMore()

      const refreshed = scroll.dataProvider.refresh({ silent: true })
      const more = scroll.loadMore()
      expect(loadFn.mock.calls[3][1]).toMatchObject({ cursor: null })
      expect(loadFn.mock.calls[4][1]).toMatchObject({ cursor: [30] })

      silent.resolve(pageAfter(0))
      await refreshed
      fourth.resolve(pageAfter(30))
      await more
      expect(ids(scroll.items.value)).toEqual(range(1, 40))

      await scroll.loadMore()
      expect(loadFn.mock.calls[5][1]).toMatchObject({ cursor: [40] })
      expect(ids(scroll.items.value)).toEqual(range(1, 50))
    })

    it('a failed next page keeps the loaded pages and its retry asks for the same page', async () => {
      const { scroll, loadFn, silent, fourth, freshFirstPage } = pagedServer()
      await scroll.reload()
      await scroll.loadMore()
      await scroll.loadMore()

      const refreshed = scroll.dataProvider.refresh({ silent: true })
      const more = scroll.loadMore()
      silent.resolve(freshFirstPage)
      await refreshed
      fourth.reject(new Error('offline'))
      await more

      expect(ids(scroll.items.value)).toEqual(range(1, 30))
      expect(scroll.error.value?.message).toBe('offline')

      await scroll.retry()
      expect(loadFn.mock.calls[5][2]).toMatchObject({ page: 4 })
    })
  })

  it('exposes hasMore and hasEarlier in the shape ScrollPagination takes', async () => {
    const { provider } = offsetServer(100)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 20 })
    await scroll.reload()

    expect(scroll.pagination.hasMore()).toBe(true)
    expect(scroll.pagination.hasEarlier?.()).toBe(false)

    await scroll.loadMore()
    await scroll.loadMore()

    expect(scroll.pagination.hasEarlier?.()).toBe(true)
  })
})

describe('useInfiniteScroll: inside a Grid', () => {
  function rowIds(wrapper: ReturnType<typeof mount>): number[] {
    return wrapper.findAll('tbody tr.grid-row').map(row => Number(row.find('td').text()))
  }

  it('loads the first page on mount and keeps the rows on screen while more load', async () => {
    const all = makeRows(30)
    const second = deferred<LoadResult<Row>>()
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockReturnValueOnce(second.promise)
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    const wrapper = mount(Grid as never, { props: { dataProvider: scroll.dataProvider, columns } })
    await flushPromises()
    expect(rowIds(wrapper)).toEqual(range(1, 10))

    const more = scroll.loadMore()
    await flushPromises()

    expect(rowIds(wrapper)).toEqual(range(1, 10))
    expect(wrapper.find('[data-qa="grid-loading"]').exists()).toBe(false)
    expect(wrapper.find('.grid').attributes('aria-busy')).toBe('false')

    second.resolve({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
    await more
    await flushPromises()

    expect(rowIds(wrapper)).toEqual(range(1, 20))
  })

  it('starts over when the sort changes', async () => {
    const { provider, loadFn } = offsetServer(30)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    const wrapper = mount(Grid as never, { props: { dataProvider: scroll.dataProvider, columns } })
    await flushPromises()
    await scroll.loadMore()
    await flushPromises()
    expect(rowIds(wrapper)).toHaveLength(20)

    await wrapper.find('[data-qa="sort-id"]').trigger('click')
    await flushPromises()

    expect(rowIds(wrapper)).toEqual(range(1, 10))
    expect(loadFn.mock.calls[2][0]).toMatchObject({ sortField: 'id', sortOrder: 'asc' })
    expect(loadFn.mock.calls[2][2]).toMatchObject({ page: 1 })
  })

  it('starts over when a filter changes', async () => {
    const stateProvider = new InMemoryStateProvider()
    const all = makeRows(30)
    const loadFn = vi.fn((_options: unknown, _keyset: unknown, offset: OffsetPaginationState | null) => {
      const page = offset?.page ?? 1
      return Promise.resolve({ items: all.slice((page - 1) * 10, page * 10), pagination: { totalItems: 30 } })
    })
    const provider = new CallbackDataProvider<Row>({ loadFn, stateProvider, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    const wrapper = mount(Grid as never, { props: { dataProvider: scroll.dataProvider, columns } })
    await flushPromises()
    await scroll.loadMore()
    await flushPromises()

    stateProvider.setFilter('name', 'row')
    await flushPromises()

    expect(rowIds(wrapper)).toEqual(range(1, 10))
    expect(loadFn).toHaveBeenCalledTimes(3)
    expect(loadFn.mock.calls[2][0]).toMatchObject({ searchParams: { name: 'row' } })
    expect(stateProvider.getValue('page')).toBeNull()
  })

  it('feeds the #pagination slot: hasMore, and loadMore appends a page and emits loaded', async () => {
    const { provider } = keysetServer(15)
    const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10 })
    const wrapper = mount(Grid as never, {
      props: { dataProvider: scroll.dataProvider, columns },
      slots: {
        pagination: ({ hasMore, loadMore }: { hasMore: boolean; loadMore: () => Promise<void> }) =>
          hasMore ? h('button', { class: 'more', onClick: loadMore }, 'Load more') : h('p', { class: 'end' }, 'All loaded')
      }
    })
    await flushPromises()
    expect(wrapper.find('.more').exists()).toBe(true)
    expect(wrapper.emitted('loaded')).toHaveLength(1)

    await wrapper.find('.more').trigger('click')
    await flushPromises()

    expect(rowIds(wrapper)).toEqual(range(1, 15))
    expect(wrapper.find('.more').exists()).toBe(false)
    expect(wrapper.find('.end').exists()).toBe(true)
    expect(wrapper.emitted('loaded')).toHaveLength(2)
  })

  it('the slot loadMore reports a failed page through @error and the #error slot', async () => {
    const all = makeRows(30)
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockRejectedValueOnce(new Error('page 2 failed'))
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    const wrapper = mount(Grid as never, {
      props: { dataProvider: scroll.dataProvider, columns },
      slots: {
        pagination: ({ loadMore }: { loadMore: () => Promise<void> }) => h('button', { class: 'more', onClick: loadMore }, 'Load more'),
        error: ({ error }: { error: Error }) => h('p', { class: 'failure' }, error.message)
      }
    })
    await flushPromises()

    await wrapper.find('.more').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('error')?.[0]).toEqual([new Error('page 2 failed')])
    expect(wrapper.find('.failure').text()).toBe('page 2 failed')
    expect(rowIds(wrapper)).toEqual(range(1, 10))
  })

  it('the slot loadMore emits no loaded while a failed page waits for retry', async () => {
    const all = makeRows(30)
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockRejectedValueOnce(new Error('page 2 failed'))
      .mockResolvedValueOnce({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    const wrapper = mount(Grid as never, {
      props: { dataProvider: scroll.dataProvider, columns },
      slots: { pagination: ({ loadMore }: { loadMore: () => Promise<void> }) => h('button', { class: 'more', onClick: loadMore }, 'Load more') }
    })
    await flushPromises()
    await wrapper.find('.more').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('error')).toHaveLength(1)

    await wrapper.find('.more').trigger('click')
    await flushPromises()

    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('loaded')).toHaveLength(1)
    expect(wrapper.emitted('error')).toHaveLength(1)

    await scroll.retry()
    await flushPromises()

    expect(rowIds(wrapper)).toEqual(range(1, 20))
  })

  it('the slot loadMore emits loaded once for a page that was asked for twice', async () => {
    const all = makeRows(30)
    const second = deferred<LoadResult<Row>>()
    const loadFn = vi.fn()
      .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
      .mockReturnValueOnce(second.promise)
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    const wrapper = mount(Grid as never, {
      props: { dataProvider: scroll.dataProvider, columns },
      slots: { pagination: ({ loadMore }: { loadMore: () => Promise<void> }) => h('button', { class: 'more', onClick: loadMore }, 'Load more') }
    })
    await flushPromises()

    await wrapper.find('.more').trigger('click')
    await wrapper.find('.more').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('loaded')).toHaveLength(1)

    second.resolve({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
    await flushPromises()

    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(rowIds(wrapper)).toEqual(range(1, 20))
    expect(wrapper.emitted('loaded')).toHaveLength(2)
  })

  it('a successful silent refresh clears #error of a failed first page', async () => {
    const loadFn = vi.fn()
      .mockRejectedValueOnce(new Error('first page failed'))
      .mockResolvedValueOnce({ items: makeRows(10), pagination: { totalItems: 30 } })
    const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    const wrapper = mount(Grid as never, {
      props: { dataProvider: scroll.dataProvider, columns },
      slots: { error: ({ error }: { error: Error }) => h('p', { class: 'failure' }, error.message) }
    })
    await flushPromises()
    expect(wrapper.find('[data-qa="grid-error"] .failure').text()).toBe('first page failed')

    await scroll.dataProvider.refresh({ silent: true })
    await flushPromises()

    expect(wrapper.find('[data-qa="grid-error"]').exists()).toBe(false)
    expect(rowIds(wrapper)).toEqual(range(1, 10))
    expect(scroll.error.value).toBeNull()
  })

  describe('retry of the #error slot', () => {
    interface ErrorScope {
      error: Error
      retry: () => Promise<void>
    }

    const errorSlot = ({ error, retry }: ErrorScope): ReturnType<typeof h> => h('p', { class: 'failure' }, [
      error.message,
      h('button', { type: 'button', class: 'retry', onClick: () => { void retry() } }, 'Retry'),
    ])

    function mountWithRetry(dataProvider: unknown): ReturnType<typeof mount> {
      return mount(Grid as never, {
        props: { dataProvider, columns },
        slots: {
          pagination: ({ loadMore }: { loadMore: () => Promise<void> }) => h('button', { class: 'more', onClick: loadMore }, 'Load more'),
          error: errorSlot,
        },
      }) as ReturnType<typeof mount>
    }

    it('asks for the failed next page again and keeps the loaded rows', async () => {
      const all = makeRows(30)
      const loadFn = vi.fn()
        .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
        .mockResolvedValueOnce({ items: all.slice(10, 20), pagination: { totalItems: 30 } })
        .mockRejectedValueOnce(new Error('page 3 failed'))
        .mockResolvedValueOnce({ items: all.slice(20, 30), pagination: { totalItems: 30 } })
      const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
      const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
      const wrapper = mountWithRetry(scroll.dataProvider)
      await flushPromises()
      await wrapper.find('.more').trigger('click')
      await flushPromises()
      await wrapper.find('.more').trigger('click')
      await flushPromises()
      expect(wrapper.find('.failure').text()).toContain('page 3 failed')
      expect(rowIds(wrapper)).toEqual(range(1, 20))

      await wrapper.find('.retry').trigger('click')
      await flushPromises()

      expect(loadFn.mock.calls.map(call => (call[2] as OffsetPaginationState).page)).toEqual([1, 2, 3, 3])
      expect(rowIds(wrapper)).toEqual(range(1, 30))
      expect(wrapper.find('[data-qa="grid-error"]').exists()).toBe(false)
      expect(wrapper.emitted('loaded')).toHaveLength(3)
      expect(wrapper.emitted('error')).toHaveLength(1)
    })

    it('asks for the same cursor again in keyset mode', async () => {
      const all = makeRows(30)
      const loadFn = vi.fn()
        .mockResolvedValueOnce({ items: all.slice(0, 10), keyset: { cursor: [10], hasNextPage: true } })
        .mockRejectedValueOnce(new Error('page 2 failed'))
        .mockResolvedValueOnce({ items: all.slice(10, 20), keyset: { cursor: [20], hasNextPage: true } })
      const provider = new CallbackDataProvider<Row>({ loadFn, keysetPaginationFn: () => {} })
      const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10 })
      const wrapper = mountWithRetry(scroll.dataProvider)
      await flushPromises()
      await wrapper.find('.more').trigger('click')
      await flushPromises()

      await wrapper.find('.retry').trigger('click')
      await flushPromises()

      expect(loadFn.mock.calls.map(call => (call[1] as KeysetPaginationState).cursor)).toEqual([null, [10], [10]])
      expect(rowIds(wrapper)).toEqual(range(1, 20))
      expect(wrapper.find('[data-qa="grid-error"]').exists()).toBe(false)
    })

    it('keeps the rows and shows the new failure when the page fails again', async () => {
      const all = makeRows(30)
      const loadFn = vi.fn()
        .mockResolvedValueOnce({ items: all.slice(0, 10), pagination: { totalItems: 30 } })
        .mockRejectedValueOnce(new Error('page 2 failed'))
        .mockRejectedValueOnce(new Error('page 2 failed again'))
      const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
      const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
      const wrapper = mountWithRetry(scroll.dataProvider)
      await flushPromises()
      await wrapper.find('.more').trigger('click')
      await flushPromises()

      await wrapper.find('.retry').trigger('click')
      await flushPromises()

      expect(rowIds(wrapper)).toEqual(range(1, 10))
      expect(wrapper.find('.failure').text()).toContain('page 2 failed again')
      expect(wrapper.emitted('error')).toEqual([[new Error('page 2 failed')], [new Error('page 2 failed again')]])
      expect(wrapper.emitted('loaded')).toHaveLength(1)
    })

    it('starts over when it was the first page that failed', async () => {
      const loadFn = vi.fn()
        .mockRejectedValueOnce(new Error('first page failed'))
        .mockResolvedValueOnce({ items: makeRows(10), pagination: { totalItems: 30 } })
      const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
      const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
      const wrapper = mountWithRetry(scroll.dataProvider)
      await flushPromises()
      expect(wrapper.find('.grid').attributes('data-loaded')).toBe('true')

      await wrapper.find('.retry').trigger('click')
      await flushPromises()

      expect(loadFn.mock.calls.map(call => (call[2] as OffsetPaginationState).page)).toEqual([1, 1])
      expect(rowIds(wrapper)).toEqual(range(1, 10))
      expect(wrapper.find('[data-qa="grid-error"]').exists()).toBe(false)
      expect(wrapper.emitted('loaded')).toHaveLength(1)
    })
  })

  it('is not interrupted by the next tick of the Grid', async () => {
    const { provider } = offsetServer(30)
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    const wrapper = mount(Grid as never, { props: { dataProvider: scroll.dataProvider, columns } })
    await flushPromises()

    await scroll.loadMore()
    await nextTick()
    await scroll.loadMore()
    await flushPromises()

    expect(rowIds(wrapper)).toEqual(range(1, 30))
    expect(scroll.hasMore.value).toBe(false)
  })
})
