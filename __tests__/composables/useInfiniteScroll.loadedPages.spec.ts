import { describe, it, expect, vi } from 'vitest'
import { h } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { useInfiniteScroll } from '../../src/composables/useInfiniteScroll'
import { CallbackDataProvider } from '../../src/providers/CallbackDataProvider'
import { Grid } from '../../src/index'
import type { Column, KeysetPaginationState, LoadResult, OffsetPaginationState } from '../../src/types'

interface Row {
  id: number
  name: string
}

const columns: Column<Row>[] = [{ key: 'id', label: 'ID' }, { key: 'name', label: 'Name' }]

function makeRows(from: number, to: number): Row[] {
  return Array.from({ length: to - from + 1 }, (_, index) => ({ id: from + index, name: `Row ${from + index}` }))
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

function offsetServer(initial: Row[]) {
  const server = { rows: initial, failPages: new Set<number>(), held: null as null | ReturnType<typeof deferred<void>> }
  const loadFn = vi.fn(async (_options: unknown, _keyset: unknown, offset: OffsetPaginationState | null): Promise<LoadResult<Row>> => {
    const page = offset?.page ?? 1
    const pageSize = offset?.pageSize ?? server.rows.length
    const snapshot = server.rows
    if (server.held) await server.held.promise
    if (server.failPages.has(page)) throw new Error(`page ${page} failed`)
    return { items: snapshot.slice((page - 1) * pageSize, page * pageSize), pagination: { totalItems: snapshot.length } }
  })
  const provider = new CallbackDataProvider<Row>({ loadFn, offsetPaginationFn: () => {} })
  const pagesAsked = (): number[] => loadFn.mock.calls.map(call => (call[2] as OffsetPaginationState).page)
  return { server, provider, loadFn, pagesAsked }
}

async function loadPages(scroll: ReturnType<typeof useInfiniteScroll<Row>>, count: number): Promise<void> {
  await scroll.reload()
  for (let page = 2; page <= count; page++) await scroll.loadMore()
}

describe("useInfiniteScroll: silentRefresh: 'loaded-pages' in offset mode", () => {
  it('asks for every loaded page at once and swaps them in together', async () => {
    const { server, provider, pagesAsked } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, silentRefresh: 'loaded-pages' })
    await loadPages(scroll, 3)
    server.rows = [{ id: 99, name: 'New' }, ...server.rows]
    server.held = deferred<void>()

    const refreshed = scroll.dataProvider.refresh({ silent: true })
    await Promise.resolve()

    expect(pagesAsked()).toEqual([1, 2, 3, 1, 2, 3])
    expect(ids(scroll.items.value)).toEqual(range(1, 30))
    expect(scroll.loading.value).toBe(false)
    expect(scroll.loadingMore.value).toBe(false)

    server.held.resolve()
    server.held = null
    const result = await refreshed

    expect(ids(scroll.items.value)).toEqual([99, ...range(1, 29)])
    expect(ids(result.items)).toEqual([99, ...range(1, 29)])
    expect(scroll.hasMore.value).toBe(true)

    await scroll.loadMore()
    expect(pagesAsked().at(-1)).toBe(4)
  })

  it('keeps the rows, sets error and waits for retry when a page fails', async () => {
    const { server, provider, pagesAsked } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, silentRefresh: 'loaded-pages' })
    await loadPages(scroll, 3)
    server.failPages.add(2)

    await expect(scroll.dataProvider.refresh({ silent: true })).rejects.toThrow('page 2 failed')

    expect(ids(scroll.items.value)).toEqual(range(1, 30))
    expect(scroll.error.value?.message).toBe('page 2 failed')

    await scroll.loadMore()
    expect(pagesAsked()).toEqual([1, 2, 3, 1, 2, 3])

    server.failPages.clear()
    server.rows = makeRows(101, 150)
    await scroll.retry()

    expect(pagesAsked()).toEqual([1, 2, 3, 1, 2, 3, 1, 2, 3])
    expect(ids(scroll.items.value)).toEqual(range(101, 130))
    expect(scroll.error.value).toBeNull()
  })

  it('is dropped when a next page starts while it is out', async () => {
    const { server, provider } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, silentRefresh: 'loaded-pages' })
    await loadPages(scroll, 2)
    server.held = deferred<void>()
    const refreshed = scroll.dataProvider.refresh({ silent: true })

    server.rows = makeRows(201, 250)
    const more = scroll.loadMore()
    server.held.resolve()
    server.held = null
    await Promise.all([refreshed, more])

    expect(ids(scroll.items.value)).toEqual([...range(1, 20), ...range(221, 230)])
  })

  it('is dropped when the list starts over while it is out, and its failure is not reported', async () => {
    const { server, provider } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, silentRefresh: 'loaded-pages' })
    await loadPages(scroll, 2)
    server.held = deferred<void>()
    server.failPages.add(2)
    const refreshed = scroll.dataProvider.refresh({ silent: true })

    const held = server.held
    server.held = null
    await scroll.reload()
    held.resolve()
    await refreshed.catch(() => {})

    expect(ids(scroll.items.value)).toEqual(range(1, 10))
    expect(scroll.error.value).toBeNull()
  })

  it('keeps the window of a bufferSize list where it was', async () => {
    const { provider } = offsetServer(makeRows(1, 100))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 20, silentRefresh: 'loaded-pages' })
    await loadPages(scroll, 4)
    expect(ids(scroll.items.value)).toEqual(range(21, 40))

    await scroll.dataProvider.refresh({ silent: true })

    expect(ids(scroll.items.value)).toEqual(range(21, 40))
    expect(scroll.skipped.value).toBe(20)
    await scroll.loadEarlier()
    expect(ids(scroll.items.value)).toEqual(range(11, 30))
  })

  it('reads the first page when nothing is loaded yet', async () => {
    const { provider, pagesAsked } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, silentRefresh: 'loaded-pages' })

    await scroll.dataProvider.refresh({ silent: true })

    expect(pagesAsked()).toEqual([1])
    expect(ids(scroll.items.value)).toEqual(range(1, 10))
  })

  it("leaves the default 'first-page' behaviour unchanged", async () => {
    const { provider, pagesAsked } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await loadPages(scroll, 3)

    await scroll.dataProvider.refresh({ silent: true })

    expect(pagesAsked()).toEqual([1, 2, 3, 1])
    expect(ids(scroll.items.value)).toEqual(range(1, 10))
  })

  it('swaps the Grid rows at once and shows the failure in #error with a working retry', async () => {
    const { server, provider } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, silentRefresh: 'loaded-pages' })
    const wrapper = mount(Grid as never, {
      props: { dataProvider: scroll.dataProvider, columns },
      slots: {
        error: ({ error, retry }: { error: Error; retry: () => Promise<void> }) =>
          h('p', { class: 'failure' }, [error.message, h('button', { type: 'button', class: 'retry', onClick: () => { void retry() } }, 'Retry')])
      }
    })
    const rowIds = (): number[] => wrapper.findAll('tbody tr.grid-row').map(row => Number(row.find('td').text()))
    await flushPromises()
    await scroll.loadMore()
    await flushPromises()

    server.failPages.add(1)
    await scroll.dataProvider.refresh({ silent: true }).catch(() => {})
    await flushPromises()
    expect(wrapper.find('.failure').text()).toContain('page 1 failed')
    expect(rowIds()).toEqual(range(1, 20))

    server.failPages.clear()
    server.rows = makeRows(301, 350)
    await wrapper.find('.retry').trigger('click')
    await flushPromises()

    expect(rowIds()).toEqual(range(301, 320))
    expect(wrapper.find('[data-qa="grid-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-qa="grid-loading"]').exists()).toBe(false)
  })
})

describe("useInfiniteScroll: silentRefresh: 'loaded-pages' in keyset mode", () => {
  function keysetServer(initial: Row[]) {
    const server = { rows: initial }
    const loadFn = vi.fn((_options: unknown, keyset: KeysetPaginationState | null): Promise<LoadResult<Row>> => {
      const after = (keyset?.cursor?.[0] as number | undefined) ?? 0
      const start = after === 0 ? 0 : server.rows.findIndex(row => row.id === after) + 1
      const items = server.rows.slice(start, start + (keyset?.pageSize ?? 10))
      const last = items[items.length - 1]
      return Promise.resolve({ items, keyset: { cursor: last ? [last.id] : null, hasNextPage: start + items.length < server.rows.length } })
    })
    const provider = new CallbackDataProvider<Row>({ loadFn, keysetPaginationFn: () => {} })
    const cursorsAsked = (): unknown[] => loadFn.mock.calls.map(call => (call[1] as KeysetPaginationState).cursor)
    return { server, provider, cursorsAsked }
  }

  it('asks for the pages one after another, each from the cursor the page before returned, and swaps them in at once', async () => {
    const { server, provider, cursorsAsked } = keysetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10, silentRefresh: 'loaded-pages' })
    await loadPages(scroll, 3)
    server.rows = [{ id: 0, name: 'New' }, ...server.rows]

    await scroll.dataProvider.refresh({ silent: true })

    expect(cursorsAsked()).toEqual([null, [10], [20], null, [9], [19]])
    expect(ids(scroll.items.value)).toEqual([0, ...range(1, 29)])

    await scroll.loadMore()
    expect(cursorsAsked().at(-1)).toEqual([29])
  })

  it('stops early when the list became shorter', async () => {
    const { server, provider } = keysetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'keyset', pageSize: 10, silentRefresh: 'loaded-pages' })
    await loadPages(scroll, 3)
    server.rows = makeRows(1, 15)

    await scroll.dataProvider.refresh({ silent: true })

    expect(ids(scroll.items.value)).toEqual(range(1, 15))
    expect(scroll.hasMore.value).toBe(false)
  })
})

describe('useInfiniteScroll: rowKey', () => {
  it('leaves out rows that are already loaded and counts them in dropped', async () => {
    const { server, provider } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, rowKey: row => row.id })
    await scroll.reload()
    server.rows = [...makeRows(91, 93), ...server.rows]

    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual(range(1, 17))
    expect(scroll.dropped.value).toBe(3)
  })

  it('asks for the next page when a whole page was already loaded', async () => {
    const { server, provider, pagesAsked } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, rowKey: row => row.id })
    await scroll.reload()
    server.rows = [...makeRows(101, 110), ...server.rows]

    await scroll.loadMore()

    expect(pagesAsked()).toEqual([1, 2, 3])
    expect(ids(scroll.items.value)).toEqual(range(1, 20))
    expect(scroll.dropped.value).toBe(10)
    expect(scroll.hasMore.value).toBe(true)
  })

  it('ends the list when the last page brings only loaded rows', async () => {
    const { server, provider, pagesAsked } = offsetServer(makeRows(1, 11))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, rowKey: row => row.id })
    await scroll.reload()
    server.rows = [...makeRows(101, 110), ...makeRows(1, 10)]

    await scroll.loadMore()
    await scroll.loadMore()

    expect(pagesAsked()).toEqual([1, 2])
    expect(ids(scroll.items.value)).toEqual(range(1, 10))
    expect(scroll.hasMore.value).toBe(false)
  })

  it('without rowKey keeps the duplicates, as before', async () => {
    const { server, provider } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10 })
    await scroll.reload()
    server.rows = [...makeRows(91, 93), ...server.rows]

    await scroll.loadMore()

    expect(ids(scroll.items.value)).toEqual([...range(1, 10), 8, 9, 10, ...range(11, 17)])
    expect(scroll.dropped.value).toBe(0)
  })

  it('starts the count over with the list, and dedupes the pages of a loaded-pages refresh', async () => {
    const { server, provider } = offsetServer(makeRows(1, 50))
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, rowKey: row => row.id, silentRefresh: 'loaded-pages' })
    await scroll.reload()
    server.rows = [...makeRows(91, 92), ...server.rows]
    await scroll.loadMore()
    expect(scroll.dropped.value).toBe(2)

    await scroll.reload()
    expect(scroll.dropped.value).toBe(0)

    await scroll.loadMore()
    await scroll.dataProvider.refresh({ silent: true })
    expect(new Set(ids(scroll.items.value)).size).toBe(scroll.items.value.length)
  })
})
