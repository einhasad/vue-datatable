import { describe, it, expect, vi } from 'vitest'
import { computed, watch } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { ArrayDataProvider } from '../src/providers/ArrayDataProvider'
import { CallbackDataProvider } from '../src/providers/CallbackDataProvider'
import { ElasticSearchDataProvider, type ElasticResponse } from '../src/providers/ElasticSearchDataProvider'
import { Grid } from '../src/index'
import type { Column, DataProvider, LoadResult } from '../src/types'

interface Doc {
  id: number
  name: string
}

const alice: Doc = { id: 1, name: 'Alice' }
const bob: Doc = { id: 2, name: 'Bob' }
const carol: Doc = { id: 3, name: 'Carol' }
const columns: Column<Doc>[] = [{ key: 'name', label: 'Name' }]

function esResponse(docs: Doc[]): ElasticResponse<Doc> {
  return {
    hits: {
      total: { value: docs.length, relation: 'eq' },
      hits: docs.map(doc => ({ _id: String(doc.id), _source: doc }))
    }
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

interface Source {
  provider: DataProvider<Doc> & { getError(): Error | null }
  respond: ReturnType<typeof vi.fn>
  rows: (docs: Doc[]) => unknown
}

function callbackSource(): Source {
  const respond = vi.fn()
  const provider = new CallbackDataProvider<Doc>({ loadFn: respond })
  return { provider, respond, rows: (docs): LoadResult<Doc> => ({ items: docs }) }
}

function elasticSource(): Source {
  const respond = vi.fn()
  const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient: respond })
  return { provider, respond, rows: esResponse }
}

function rowNames(wrapper: ReturnType<typeof mount>): string[] {
  return wrapper.findAll('tbody tr.grid-row').map(row => row.text())
}

describe.each([
  ['CallbackDataProvider', callbackSource],
  ['ElasticSearchDataProvider', elasticSource]
])('%s.refresh({ silent: true })', (_name, createSource) => {
  it('keeps the rows and the loading flag while it runs, then swaps the rows', async () => {
    const { provider, respond, rows } = createSource()
    const reload = deferred<unknown>()
    respond.mockResolvedValueOnce(rows([alice])).mockReturnValueOnce(reload.promise)
    await provider.load()
    const loadingStates: boolean[] = []
    watch(() => provider.isLoading(), loading => loadingStates.push(loading), { flush: 'sync' })

    const refreshed = provider.refresh({ silent: true })
    expect(provider.isLoading()).toBe(false)
    expect(provider.getCurrentItems()).toEqual([alice])

    reload.resolve(rows([bob]))
    const result = await refreshed

    expect(result.items).toEqual([bob])
    expect(provider.getCurrentItems()).toEqual([bob])
    expect(loadingStates).toEqual([])
  })

  it('rejects when it fails and leaves rows and error as they were', async () => {
    const { provider, respond, rows } = createSource()
    respond.mockResolvedValueOnce(rows([alice])).mockRejectedValueOnce(new Error('offline'))
    await provider.load()

    await expect(provider.refresh({ silent: true })).rejects.toThrow('offline')

    expect(provider.getCurrentItems()).toEqual([alice])
    expect(provider.getError()).toBeNull()
    expect(provider.isLoading()).toBe(false)
  })

  it('clears the error of an earlier load when it succeeds', async () => {
    const { provider, respond, rows } = createSource()
    respond.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(rows([alice]))
    await provider.load().catch(() => {})
    expect(provider.getError()?.message).toBe('down')

    await provider.refresh({ silent: true })

    expect(provider.getError()).toBeNull()
    expect(provider.getCurrentItems()).toEqual([alice])
  })

  it('drops its result when a regular load started while it was out', async () => {
    const { provider, respond, rows } = createSource()
    const silent = deferred<unknown>()
    respond
      .mockResolvedValueOnce(rows([alice]))
      .mockReturnValueOnce(silent.promise)
      .mockResolvedValueOnce(rows([bob]))
    await provider.load()

    const silentRefresh = provider.refresh({ silent: true })
    await provider.load()
    silent.resolve(rows([carol]))
    await silentRefresh

    expect(provider.getCurrentItems()).toEqual([bob])
    expect(provider.isLoading()).toBe(false)
  })

  it('joins a regular load that is running instead of sending a request', async () => {
    const { provider, respond, rows } = createSource()
    const running = deferred<unknown>()
    respond.mockReturnValueOnce(running.promise)

    const regular = provider.load()
    const silentRefresh = provider.refresh({ silent: true })
    running.resolve(rows([alice]))

    expect((await silentRefresh).items).toEqual([alice])
    expect((await regular).items).toEqual([alice])
    expect(respond).toHaveBeenCalledOnce()
    expect(provider.isLoading()).toBe(false)
  })

  it('lets the newest of two silent refreshes win', async () => {
    const { provider, respond, rows } = createSource()
    const first = deferred<unknown>()
    respond.mockReturnValueOnce(first.promise).mockResolvedValueOnce(rows([bob]))

    const firstRefresh = provider.refresh({ silent: true })
    await provider.refresh({ silent: true })
    first.resolve(rows([alice]))
    await firstRefresh

    expect(provider.getCurrentItems()).toEqual([bob])
  })

  it('refresh() without options still shows loading', async () => {
    const { provider, respond, rows } = createSource()
    respond.mockResolvedValue(rows([alice]))

    const refreshed = provider.refresh()
    expect(provider.isLoading()).toBe(true)
    await refreshed

    expect(provider.isLoading()).toBe(false)
  })

  it('updates the Grid rows without the loading row, aria-busy or a loaded event', async () => {
    const { provider, respond, rows } = createSource()
    const reload = deferred<unknown>()
    respond.mockResolvedValueOnce(rows([alice])).mockReturnValueOnce(reload.promise)
    const wrapper = mount(Grid as never, { props: { dataProvider: provider, columns } })
    await flushPromises()
    expect(wrapper.emitted('loaded')).toHaveLength(1)

    const refreshed = provider.refresh({ silent: true })
    await flushPromises()
    expect(wrapper.find('[data-qa="grid-loading"]').exists()).toBe(false)
    expect(wrapper.find('.grid').attributes('aria-busy')).toBe('false')
    expect(rowNames(wrapper)).toEqual(['Alice'])

    reload.resolve(rows([bob, carol]))
    await refreshed
    await flushPromises()

    expect(rowNames(wrapper)).toEqual(['Bob', 'Carol'])
    expect(wrapper.emitted('loaded')).toHaveLength(1)
  })
})

describe('CallbackDataProvider: silent refresh and dedupe', () => {
  it('does not share a silent refresh with an identical regular load of the same tick', async () => {
    const loadFn = vi.fn().mockResolvedValue({ items: [alice] })
    const provider = new CallbackDataProvider<Doc>({ loadFn, dedupe: 'tick' })

    const silent = provider.refresh({ silent: true })
    const regular = provider.load()
    expect(provider.isLoading()).toBe(true)
    await Promise.all([silent, regular])

    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(provider.isLoading()).toBe(false)
  })
})

describe('CallbackDataProvider: keyset state', () => {
  it('is reactive, so the Grid follows a cursor stored during a silent refresh', async () => {
    const provider = new CallbackDataProvider<Doc>({
      loadFn: () => Promise.resolve({ items: [alice] }),
      keysetPaginationFn: () => {}
    })
    const hasNextPage = computed(() => provider.getKeysetPagination()?.hasNextPage ?? false)

    expect(hasNextPage.value).toBe(false)
    provider.setKeysetPagination({ cursor: [1], pageSize: 1, hasNextPage: true })

    expect(hasNextPage.value).toBe(true)
  })
})

describe('ArrayDataProvider.refresh({ silent: true })', () => {
  it('re-applies the state without touching the loading flag', async () => {
    const provider = new ArrayDataProvider<Doc>({ items: [alice, bob] })
    await provider.load()
    const loadingStates: boolean[] = []
    watch(() => provider.isLoading(), loading => loadingStates.push(loading), { flush: 'sync' })

    provider.getStateProvider().setFilter('name', 'bob')
    const result = await provider.refresh({ silent: true })

    expect(result.items).toEqual([bob])
    expect(provider.getCurrentItems()).toEqual([bob])
    expect(loadingStates).toEqual([])
  })

  it('refresh() without options toggles the loading flag', async () => {
    const provider = new ArrayDataProvider<Doc>({ items: [alice] })
    const loadingStates: boolean[] = []
    watch(() => provider.isLoading(), loading => loadingStates.push(loading), { flush: 'sync' })

    await provider.refresh()

    expect(loadingStates).toEqual([true, false])
  })
})
